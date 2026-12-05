<?php

namespace Tests\Feature;

use App\Models\Album;
use App\Models\CollectionItem;
use App\Models\ListeningEvent;
use App\Models\Release;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseMigrations;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use Symfony\Component\Process\Process;
use Tests\TestCase;

class LibraryCreationTest extends TestCase
{
    use DatabaseMigrations;

    protected function beforeRefreshingDatabase(): void
    {
        $this->assertTrue(app()->environment('testing'));
        $this->assertSame('pgsql', DB::connection()->getDriverName());
        $this->assertSame('rotation_test', DB::selectOne('SELECT current_database() AS name')->name);
    }

    protected function setUp(): void
    {
        parent::setUp();
        Http::preventStrayRequests();
    }

    private function account(): User
    {
        $user = User::factory()->create();
        $this->app['auth']->guard('sanctum')->forgetUser();
        $this->actingAs($user, 'web');

        return $user;
    }

    private function key(): array
    {
        return ['Idempotency-Key' => (string) Str::uuid()];
    }

    public function test_listen_retry_replays_the_same_id_and_rejects_a_different_payload(): void
    {
        $this->account();
        $album = Album::factory()->create();
        $url = '/api/v1/library/listening/'.$album->musicbrainz_id;
        $key = $this->key();
        $first = $this->postJson($url, [], $key)->assertCreated()->json('data');
        $this->travel(2)->minutes();
        $this->postJson($url, [], $key)->assertCreated()->assertHeader('Idempotency-Replayed', 'true')
            ->assertJsonPath('data', $first);
        $this->postJson($url, ['listened_at' => '2025-01-02T03:04:05Z'], $key)->assertConflict()
            ->assertJsonPath('error.code', 'idempotency_conflict');
        $this->postJson($url, [], ['Idempotency-Key' => 'invalid'])->assertUnprocessable();
        $this->postJson($url, [], $this->key())->assertCreated()->assertJsonMissing(['id' => $first['id']]);
        $this->postJson($url)->assertCreated(); // Existing clients do not need a key.
        $this->assertDatabaseCount('listening_events', 3);
    }

    public function test_copy_retry_is_scoped_by_account_and_operation_and_cannot_recreate_a_removed_copy(): void
    {
        $this->account();
        $release = Release::factory()->create();
        $url = '/api/v1/library/collection/releases/'.$release->musicbrainz_id;
        $key = $this->key();
        $first = $this->postJson($url, ['notes' => 'My copy'], $key)->assertCreated()->json('data.id');
        $this->postJson($url, ['acquired_on' => null, 'notes' => 'My copy'], $key)
            ->assertCreated()->assertHeader('Idempotency-Replayed', 'true')->assertJsonPath('data.id', $first);
        $this->postJson($url, ['notes' => 'Another copy'], $key)->assertConflict();
        $this->postJson($url, ['notes' => 'My copy'], $this->key())->assertCreated()->assertJsonMissing(['id' => $first]);
        $this->postJson('/api/v1/library/listening/'.$release->album->musicbrainz_id, [], $key)->assertCreated();
        $this->deleteJson('/api/v1/library/collection/'.$first)->assertNoContent();
        $this->postJson($url, ['notes' => 'My copy'], $key)->assertGone();

        $this->account();
        $this->postJson($url, ['notes' => 'My copy'], $key)->assertCreated()->assertJsonMissing(['id' => $first]);
        $this->assertDatabaseCount('collection_items', 2);
    }

    public static function operations(): array
    {
        return ['listen' => ['listen', ListeningEvent::class], 'copy' => ['copy', CollectionItem::class]];
    }

    public function test_failed_import_rolls_back_the_key_so_the_attempt_can_be_retried(): void
    {
        $this->account();
        $key = $this->key();
        $mbid = (string) Str::uuid();
        $url = '/api/v1/library/listening/'.$mbid;
        config(['services.musicbrainz.contact' => 'tests@example.invalid']);
        Http::fake(['musicbrainz.org/*' => Http::response([], 503)]);

        $this->postJson($url, [], $key)->assertServiceUnavailable();
        $this->assertDatabaseCount('library_creation_attempts', 0);
        $this->assertDatabaseCount('listening_events', 0);

        Album::factory()->create(['musicbrainz_id' => $mbid]);
        $this->postJson($url, [], $key)->assertCreated();
        $this->assertDatabaseCount('library_creation_attempts', 1);
    }

    #[DataProvider('operations')]
    public function test_two_connections_racing_with_the_same_key_create_only_one_resource(string $operation, string $model): void
    {
        $user = $this->account();
        $mbid = $operation === 'listen' ? Album::factory()->create()->musicbrainz_id : Release::factory()->create()->musicbrainz_id;
        $path = $operation === 'listen' ? '/api/v1/library/listening/'.$mbid : '/api/v1/library/collection/releases/'.$mbid;
        $key = $this->key();
        $worker = new Process([PHP_BINARY, '-r', <<<'PHP'
            require 'vendor/autoload.php';
            $app = require 'bootstrap/app.php';
            $app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
            if (!$app->environment('testing') || Illuminate\Support\Facades\DB::selectOne('SELECT current_database() AS name')->name !== 'rotation_test') {
                exit(2);
            }
            Illuminate\Support\Facades\DB::statement("SET application_name = 'spine_creation_race'");
            $request = Illuminate\Http\Request::create($argv[1], 'POST', [], [], [], ['HTTP_IDEMPOTENCY_KEY' => $argv[2]]);
            $app->instance('request', $request);
            $request->setUserResolver(fn () => App\Models\User::findOrFail($argv[3]));
            $catalogue = $app->make(App\Services\Catalogue\CatalogueService::class);
            $creation = $app->make(App\Services\Library\IdempotentCreation::class);
            $response = $argv[5] === 'listen'
                ? $app->make(App\Http\Controllers\LibraryActivityController::class)->recordListen($request, $argv[4], $catalogue, $creation)
                : $app->make(App\Http\Controllers\CollectionController::class)->store($request, $argv[4], $catalogue, $creation);
            echo json_encode([$response->getStatusCode(), $response->headers->get('Idempotency-Replayed'), $response->getData()->data->id]);
            PHP, $path, $key['Idempotency-Key'], (string) $user->id, $mbid, $operation], base_path(), [
            'APP_ENV' => 'testing',
            'DB_CONNECTION' => 'pgsql',
            'DB_URL' => '',
            'DB_HOST' => config('database.connections.pgsql.host'),
            'DB_PORT' => (string) config('database.connections.pgsql.port'),
            'DB_DATABASE' => 'rotation_test',
            'DB_USERNAME' => config('database.connections.pgsql.username'),
            'DB_PASSWORD' => config('database.connections.pgsql.password'),
        ], timeout: 10);

        Event::listen('eloquent.creating: '.$model, function () use ($worker) {
            $worker->start();
            $until = microtime(true) + 5;
            do {
                DB::select('SELECT pg_stat_clear_snapshot()');
                $waiting = DB::selectOne("SELECT 1 FROM pg_stat_activity WHERE application_name = 'spine_creation_race' AND wait_event_type = 'Lock'");
                if ($waiting !== null) {
                    return;
                }
                usleep(10000);
            } while ($worker->isRunning() && microtime(true) < $until);
            $this->fail('The second connection did not reach the contested key (exit '.$worker->getExitCode().'): '.$worker->getOutput().$worker->getErrorOutput());
        });

        try {
            $id = $this->postJson($path, [], $key)->assertCreated()->json('data.id');
            $this->assertSame(0, $worker->wait(), $worker->getErrorOutput());
            $this->assertSame([201, 'true', $id], json_decode($worker->getOutput(), true, flags: JSON_THROW_ON_ERROR));
            $this->assertSame(1, $model::count());
        } finally {
            if ($worker->isRunning()) {
                $worker->stop();
            }
        }
    }
}
