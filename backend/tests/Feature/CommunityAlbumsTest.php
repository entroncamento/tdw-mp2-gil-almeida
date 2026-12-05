<?php

namespace Tests\Feature;

use App\Jobs\RefreshCommunityAlbums;
use App\Services\Catalogue\CommunityAlbums;
use App\Services\MusicBrainz\MusicBrainzClient;
use App\Services\MusicBrainz\MusicBrainzTransport;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class CommunityAlbumsTest extends TestCase
{
    use RefreshDatabase;

    private const API = '/api/v1/catalogue/community-albums';

    protected function beforeRefreshingDatabase(): void
    {
        $this->assertTrue(app()->environment('testing'));
        $this->assertSame('rotation_test', DB::selectOne('SELECT current_database() AS name')->name);
    }

    public static function outages(): array
    {
        return [
            'first candidate' => [0, false],
            'midway with empty snapshot' => [1, false],
            'midway with complete snapshot' => [1, true],
        ];
    }

    #[DataProvider('outages')]
    public function test_musicbrainz_cooldown_defers_and_resumes_the_refresh(int $failsAt, bool $hasSnapshot): void
    {
        $ids = [
            '11111111-1111-4111-8111-111111111111',
            '22222222-2222-4222-8222-222222222222',
            '33333333-3333-4333-8333-333333333333',
        ];
        $album = fn ($id, $title = 'Album') => [
            'id' => $id, 'title' => $title, 'primary-type' => 'Album', 'secondary-types' => [],
            'releases' => [['status' => 'Official']], 'rating' => ['value' => 4.5, 'votes-count' => 42],
        ];
        if ($hasSnapshot) {
            Cache::put(CommunityAlbums::SNAPSHOT, ['updated' => now()->subDays(2)->timestamp, 'albums' => [
                $album($ids[2], 'Last complete ranking'),
            ]]);
        }

        config([
            'services.musicbrainz.contact' => 'ci@example.invalid',
            'musicbrainz_transport.enabled' => true,
            'musicbrainz_transport.interval_ms' => 0,
            'musicbrainz_transport.max_wait_ms' => 0,
        ]);
        Http::preventStrayRequests();
        $failing = Http::sequence()->push([], 503, ['Retry-After' => '120'])->push($album($ids[$failsAt]));
        $responses = ['api.listenbrainz.org/*' => Http::response(['payload' => ['release_groups' => array_map(
            fn ($id) => ['release_group_mbid' => $id, 'listen_count' => 400], $ids,
        )]])];
        foreach ($ids as $i => $id) {
            $responses["musicbrainz.org/ws/2/release-group/{$id}*"] = $i === $failsAt ? $failing : Http::response($album($id));
        }
        Http::fake($responses);
        $catalogue = app(CommunityAlbums::class);
        $musicBrainz = app(MusicBrainzClient::class);

        $job = (new RefreshCommunityAlbums)->withFakeQueueInteractions();
        $job->handle($catalogue, $musicBrainz);
        $job->assertReleased(120);
        Http::assertSentCount($failsAt + 2);
        $partial = $this->getJson(self::API)->assertOk()
            ->assertJsonPath('meta.available', $hasSnapshot || $failsAt > 0)
            ->assertJsonPath('meta.partial', ! $hasSnapshot && $failsAt > 0);
        if ($hasSnapshot) {
            $partial->assertJsonPath('data.0.title', 'Last complete ranking');
        } elseif ($failsAt > 0) {
            $partial->assertJsonPath('data.0.id', $ids[0])->assertJsonCount(1, 'data');
        }

        // A worker waking too early must not make any more requests.
        $early = (new RefreshCommunityAlbums)->withFakeQueueInteractions();
        $early->handle($catalogue, $musicBrainz);
        $early->assertReleased();
        Http::assertSentCount($failsAt + 2);

        Cache::store('database')->put(MusicBrainzTransport::NEXT_KEY, microtime(true) - 1, 120);
        $resumed = (new RefreshCommunityAlbums)->withFakeQueueInteractions();
        $resumed->handle($catalogue, $musicBrainz);
        $resumed->assertNotReleased();
        Http::assertSentCount(5); // ListenBrainz once, three albums, and one 503.
        $this->getJson(self::API)->assertOk()->assertJsonPath('meta.available', true)
            ->assertJsonPath('meta.partial', false)->assertJsonPath('meta.total', 3)
            ->assertJsonPath('data.0.id', $ids[0]);
        Http::assertSentCount(5);
    }

    public function test_first_visit_schedules_one_background_refresh_without_calling_providers(): void
    {
        config(['queue.default' => 'database']);
        Queue::fake();
        Http::preventStrayRequests();

        $this->getJson(self::API)->assertOk()->assertJsonPath('meta.available', false)->assertJsonCount(0, 'data');
        $this->getJson(self::API)->assertOk()->assertJsonPath('meta.available', false);
        Queue::assertPushedOn('catalogue', RefreshCommunityAlbums::class);
        Queue::assertPushed(RefreshCommunityAlbums::class, 1);
        Http::assertNothingSent();
    }

    public function test_refresh_confirms_album_types_and_ranks_globally_before_pagination(): void
    {
        $popular = '11111111-1111-4111-8111-111111111111';
        $oneVote = '22222222-2222-4222-8222-222222222222';
        $single = '33333333-3333-4333-8333-333333333333';
        $live = '44444444-4444-4444-8444-444444444444';
        $candidate = fn ($id, $listens) => ['release_group_mbid' => $id, 'listen_count' => $listens];
        $album = fn ($id, $title, $value, $votes, $type = 'Album', $secondary = []) => [
            'id' => $id, 'title' => $title, 'primary-type' => $type, 'secondary-types' => $secondary,
            'releases' => [['status' => 'Official']], 'rating' => ['value' => $value, 'votes-count' => $votes],
        ];

        config(['services.musicbrainz.contact' => 'ci@example.invalid', 'musicbrainz_transport.enabled' => false]);
        Http::preventStrayRequests();
        Http::fake([
            'api.listenbrainz.org/*' => Http::response(['payload' => ['release_groups' => [
                $candidate($oneVote, 1000), $candidate($single, 850), $candidate($popular, 600),
                $candidate($live, 500), $candidate($popular, 100),
            ]]]),
            "musicbrainz.org/ws/2/release-group/{$popular}*" => Http::response($album($popular, 'Many votes', 4.65, 80)),
            "musicbrainz.org/ws/2/release-group/{$oneVote}*" => Http::response($album($oneVote, 'One vote', 5, 1)),
            "musicbrainz.org/ws/2/release-group/{$single}*" => Http::response($album($single, 'Single', 5, 900, 'Single')),
            "musicbrainz.org/ws/2/release-group/{$live}*" => Http::response($album($live, 'Live', 4.5, 40, 'Album', ['Live'])),
        ]);
        (new RefreshCommunityAlbums)->handle(app(CommunityAlbums::class), app(MusicBrainzClient::class));
        Http::assertSentCount(5);

        $this->getJson(self::API.'?limit=1')->assertOk()->assertJsonPath('meta.available', true)
            ->assertJsonPath('meta.total', 2)->assertJsonPath('data.0.id', $popular)->assertJsonPath('data.0.rating.votes', 80);
        $this->getJson(self::API.'?limit=1&offset=1')->assertOk()->assertJsonPath('data.0.id', $oneVote);
        $this->getJson(self::API.'?scope=all&limit=1&offset=1')->assertOk()->assertJsonPath('data.0.id', $live);
        Http::assertSentCount(5);
    }

    public function test_upstream_failure_keeps_the_last_snapshot(): void
    {
        $previous = ['updated' => now()->subDays(2)->timestamp, 'albums' => []];
        Cache::put(CommunityAlbums::SNAPSHOT, $previous);
        Http::preventStrayRequests();
        Http::fake(['api.listenbrainz.org/*' => Http::response([], 503)]);

        try {
            app(CommunityAlbums::class)->refresh(app(MusicBrainzClient::class));
            $this->fail('The failed job should report the upstream error.');
        } catch (\Illuminate\Http\Client\RequestException $exception) {
            $this->assertSame(503, $exception->response->status());
        }
        $this->assertSame($previous, Cache::get(CommunityAlbums::SNAPSHOT));
    }
}
