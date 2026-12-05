<?php

namespace Tests\Feature;

use App\Jobs\ProcessLastFmImport;
use App\Models\Album;
use App\Models\Artist;
use App\Models\Release;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

class ArchiveStudioTest extends TestCase
{
    use RefreshDatabase;

    private const API = '/api/v1/archive/studio';

    protected function beforeRefreshingDatabase(): void
    {
        $this->assertTrue(app()->environment('testing'));
        $this->assertSame('pgsql', DB::connection()->getDriverName());
        $this->assertSame('rotation_test', DB::selectOne('SELECT current_database() AS name')->name);
    }

    private function asAccount(User $user): self
    {
        $this->app['auth']->guard('sanctum')->forgetUser();
        $this->actingAs($user->fresh(), 'web');
        $this->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('data.id', $user->id);

        return $this;
    }

    private function credit(Album $album, Artist $artist, int $position = 1): void
    {
        DB::table('album_artists')->insert(['album_id' => $album->id, 'artist_id' => $artist->id, 'position' => $position, 'credited_name' => $artist->name, 'join_phrase' => '']);
    }

    public function test_private_routes_and_account_precondition(): void
    {
        foreach (['passports', 'records', 'sessions', 'maps', 'challenges', 'scrobbles', 'yearbook'] as $path) {
            $this->getJson(self::API.'/'.$path)->assertUnauthorized();
        }
        $user = User::factory()->create();
        $this->asAccount($user)->getJson(self::API.'/yearbook', ['X-Rotation-Account' => '999999'])->assertStatus(409);
    }

    public function test_lastfm_csv_upload_is_private_and_processes_duplicate_and_rejected_rows(): void
    {
        [$owner, $other] = User::factory()->count(2)->create()->all();
        $route = self::API.'/lastfm-import';
        $csv = "\xEF\xBB\xBFartist,album,track,timestamp,track_mbid\r\n"
            ."Sweet Trip,Test,\"Milk, live\",1643633213,\r\n"
            ."sweet trip,test,\"milk, live\",1643633213,\r\n"
            ."Sweet Trip,Test,Bad timestamp,unknown,\r\n";
        Queue::fake();
        $headers = ['Accept' => 'application/json'];
        $queued = $this->asAccount($owner)->post($route, [
            'csv' => UploadedFile::fake()->createWithContent('scrobbles.csv', $csv),
        ], $headers)->assertAccepted()->assertJsonPath('data.job.status', 'queued');
        $id = $queued->json('data.job.id');
        $this->post($route, ['csv' => UploadedFile::fake()->createWithContent('again.csv', $csv)], $headers)
            ->assertAccepted()->assertJsonPath('data.job.id', $id);
        Queue::assertPushed(ProcessLastFmImport::class, 1);

        $this->asAccount($other)->getJson($route)->assertOk()->assertJsonPath('data.job', null);
        (new ProcessLastFmImport($id))->handle();
        (new ProcessLastFmImport($id))->handle();

        $this->asAccount($owner)->getJson($route)->assertOk()
            ->assertJsonPath('data.job.status', 'completed')
            ->assertJsonPath('data.job.imported', 1)
            ->assertJsonPath('data.job.skipped', 1)
            ->assertJsonPath('data.job.rejected', 1);
        $this->assertDatabaseHas('lastfm_scrobbles', ['user_id' => $owner->id, 'track' => 'Milk, live']);
        $this->assertDatabaseMissing('lastfm_import_chunks', ['lastfm_import_id' => $id]);
    }

    public function test_passport_preserves_copy_identity_and_history(): void
    {
        [$owner, $other] = User::factory()->count(2)->create()->all();
        $release = Release::factory()->create();
        $copy = $owner->collectionItems()->create(['release_id' => $release->id]);
        $second = $owner->collectionItems()->create(['release_id' => $release->id]);
        $payload = ['acquired_on' => '2025-01-03', 'notes' => 'Private', 'condition' => 'NM', 'spine_colour' => 'black', 'purchase_cents' => 774, 'purchase_currency' => 'EUR', 'purchase_source' => 'Record shop'];
        $path = self::API.'/passports/'.$copy->id;
        $this->asAccount($other)->getJson($path)->assertNotFound();
        $this->patchJson($path, $payload)->assertNotFound();
        $this->asAccount($owner)->patchJson($path, $payload)->assertOk()->assertJsonPath('data.copy.purchase_cents', 774)->assertJsonCount(1, 'data.history');
        $this->patchJson($path, $payload)->assertOk()->assertJsonCount(1, 'data.history');
        $this->patchJson($path, array_replace($payload, ['purchase_cents' => -1]))->assertUnprocessable();
        $this->assertDatabaseHas('collection_items', ['id' => $second->id, 'purchase_cents' => null]);
        $this->getJson(self::API.'/passports')->assertJsonPath('data.total', 2);
    }

    public function test_sessions_record_each_album_once_and_are_owner_scoped(): void
    {
        Http::fake();
        [$owner, $other] = User::factory()->count(2)->create()->all();
        [$first, $second] = Album::factory()->count(2)->create()->all();
        $this->asAccount($owner)->getJson(self::API.'/records')->assertOk()->assertJsonPath('data.total', 2);
        $payload = ['title' => 'Evening', 'albums' => [$second->musicbrainz_id, $first->musicbrainz_id]];
        $id = $this->postJson(self::API.'/sessions', $payload)->assertCreated()->json('data.id');
        $this->getJson(self::API.'/sessions')->assertJsonPath('data.items.0.records.0.mbid', $second->musicbrainz_id);
        $this->assertDatabaseCount('listening_events', 0);
        $path = self::API.'/sessions/'.$id;
        $this->asAccount($other)->putJson($path.'/complete')->assertNotFound();
        $this->asAccount($owner)->putJson($path.'/complete')->assertOk();
        $this->putJson($path.'/complete')->assertOk();
        $this->assertDatabaseCount('listening_events', 2);
        $this->deleteJson($path)->assertConflict();
        Http::assertNothingSent();
    }

    public function test_map_filters_use_real_catalogue_connections(): void
    {
        Http::fake();
        $user = User::factory()->create();
        $artist = Artist::factory()->create(['name' => 'Mapped artist']);
        $album = Album::factory()->create(['first_release_date' => '1997']);
        $this->credit($album, $artist);
        $this->credit($album, $artist, 2);
        $otherAlbum = Album::factory()->create(['first_release_date' => '2002']);
        $related = Artist::factory()->create(['name' => 'Related artist']);
        $this->credit($otherAlbum, $related);
        $genre = DB::table('genres')->insertGetId(['name' => 'Test genre']);
        foreach ([$album, $otherAlbum] as $entry) {
            DB::table('album_genres')->insert(['album_id' => $entry->id, 'genre_id' => $genre, 'vote_count' => 1]);
        }
        $this->asAccount($user)->getJson(self::API.'/maps?genre=Test%20genre')->assertOk()->assertJsonPath('data.total', 2);
        $this->getJson(self::API.'/maps?artist='.$artist->musicbrainz_id.'&decade=1990')->assertOk()->assertJsonPath('data.total', 1)->assertJsonPath('data.artists.0.count', 1)->assertJsonPath('data.records.0.mbid', $album->musicbrainz_id)->assertJsonPath('data.related.0.mbid', $related->musicbrainz_id);
        $this->getJson(self::API.'/maps?artist='.$artist->musicbrainz_id.'&decade=2000')->assertOk()->assertJsonPath('data.total', 0);
        Http::assertNothingSent();
    }

    public function test_challenge_counts_unique_albums_inside_inclusive_period(): void
    {
        [$owner, $other] = User::factory()->count(2)->create()->all();
        [$first, $second] = Album::factory()->count(2)->create()->all();
        foreach (['2025-12-01T00:00:00Z', '2025-12-31T23:59:59Z'] as $date) {
            $owner->listeningEvents()->create(['album_id' => $first->id, 'listened_at' => $date]);
        }
        $owner->listeningEvents()->create(['album_id' => $second->id, 'listened_at' => '2026-01-01T00:00:00Z']);
        $other->listeningEvents()->create(['album_id' => $second->id, 'listened_at' => '2025-12-02T00:00:00Z']);
        $this->asAccount($owner)->postJson(self::API.'/challenges', ['title' => 'December', 'metric' => 'albums', 'target' => 2, 'starts_on' => '2025-12-01', 'ends_on' => '2025-12-31'])->assertCreated();
        $this->getJson(self::API.'/challenges')->assertJsonPath('data.items.0.progress', 1);
        $this->asAccount($other)->getJson(self::API.'/challenges')->assertJsonPath('data.total', 0);
    }

    public function test_scrobbles_are_private_idempotent_and_not_album_listens(): void
    {
        [$owner, $other] = User::factory()->count(2)->create()->all();
        $payload = ['records' => [['artist' => 'Radiohead', 'track' => 'Nude', 'album' => 'In Rainbows', 'uts' => 1735732800], ['artist' => 'Radiohead', 'track' => 'Nude', 'album' => 'In Rainbows', 'uts' => 1735732801]]];
        $this->asAccount($owner)->postJson(self::API.'/scrobbles', $payload)->assertOk()->assertJsonPath('data.imported', 2);
        $this->postJson(self::API.'/scrobbles', $payload)->assertOk()->assertJsonPath('data.skipped', 2);
        $this->assertDatabaseCount('listening_events', 0);
        $this->getJson(self::API.'/scrobbles')->assertJsonPath('data.count', 2)->assertJsonCount(12, 'data.trend');
        $this->asAccount($other)->getJson(self::API.'/scrobbles')->assertJsonPath('data.count', 0);
        $this->deleteJson(self::API.'/scrobbles')->assertJsonPath('data.deleted', 0);
        $this->asAccount($owner)->deleteJson(self::API.'/scrobbles')->assertJsonPath('data.deleted', 2);
    }

    public function test_invalid_scrobble_batch_does_not_partially_import(): void
    {
        $user = User::factory()->create();
        $this->asAccount($user)->postJson(self::API.'/scrobbles', ['records' => [['artist' => 'A', 'track' => 'T', 'uts' => 1735732800], ['artist' => 'A', 'track' => 'T', 'uts' => -1]]])->assertUnprocessable();
        $this->assertDatabaseCount('lastfm_scrobbles', 0);
    }

    public function test_yearbook_separates_units_and_fills_empty_months(): void
    {
        $user = User::factory()->create();
        $album = Album::factory()->create();
        $user->listeningEvents()->create(['album_id' => $album->id, 'listened_at' => '2025-01-01T00:00:00Z']);
        $user->listeningEvents()->create(['album_id' => $album->id, 'listened_at' => '2026-01-01T00:00:00Z']);
        $this->asAccount($user)->postJson(self::API.'/scrobbles', ['records' => [['artist' => 'A', 'track' => 'T', 'uts' => 1735732800]]])->assertOk();
        $this->getJson(self::API.'/yearbook?year=2025')->assertOk()->assertJsonPath('data.listens', 1)->assertJsonPath('data.unique_albums', 1)->assertJsonPath('data.imported.count', 1)->assertJsonCount(12, 'data.months')->assertJsonPath('data.months.0.listens', 1)->assertJsonPath('data.months.0.scrobbles', 1)->assertJsonPath('data.months.1.scrobbles', 0);
    }
}
