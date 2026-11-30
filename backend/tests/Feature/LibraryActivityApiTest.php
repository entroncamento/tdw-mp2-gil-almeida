<?php

namespace Tests\Feature;

use App\Models\Album;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class LibraryActivityApiTest extends TestCase
{
    use RefreshDatabase;

    private const API = '/api/v1/library';

    private const ALBUM = 'aaaaaaaa-1111-4111-8111-111111111111';

    private const URL = 'https://musicbrainz.org/ws/2';

    protected function beforeRefreshingDatabase(): void
    {
        $this->assertTrue(app()->environment('testing'));
        $this->assertSame('pgsql', DB::connection()->getDriverName());
        $this->assertSame('rotation_test', DB::selectOne('SELECT current_database() AS name')->name);
    }

    protected function setUp(): void
    {
        parent::setUp();
        config([
            'musicbrainz_transport.enabled' => false,
            'services.musicbrainz.base_url' => self::URL,
            'services.musicbrainz.contact' => 'https://example.com',
        ]);
        Http::preventStrayRequests();
    }

    public function test_all_endpoints_require_authentication(): void
    {
        $this->getJson(self::API.'/listening')->assertUnauthorized();
        $this->postJson(self::API.'/listening/'.self::ALBUM)->assertUnauthorized();
        $this->deleteJson(self::API.'/listening/1')->assertUnauthorized();
        $this->getJson(self::API.'/ratings')->assertUnauthorized();
        $this->getJson(self::API.'/ratings/'.self::ALBUM)->assertUnauthorized();
        $this->putJson(self::API.'/ratings/'.self::ALBUM, ['score' => 8])->assertUnauthorized();
        $this->deleteJson(self::API.'/ratings/'.self::ALBUM)->assertUnauthorized();
        Http::assertNothingSent();
    }

    public function test_repeat_listens_preserve_history_and_do_not_change_wishlist(): void
    {
        $user = User::factory()->create();
        $album = Album::factory()->create(['last_synced_at' => now()->subDays(30)]);
        $user->wishlistEntries()->create(['album_id' => $album->id]);
        $this->actingAs($user, 'web');
        $url = self::API.'/listening/'.$album->musicbrainz_id;
        $first = $this->postJson($url, ['listened_at' => '2025-01-01T10:00:00+02:00'])->assertCreated()
            ->assertJsonPath('data.listened_at', '2025-01-01T08:00:00+00:00')->json('data.id');
        $second = $this->postJson($url)->assertCreated()->assertJsonPath('data.album.mbid', $album->musicbrainz_id)
            ->assertJsonMissingPath('data.user_id')->json('data.id');
        $this->assertNotSame($first, $second);
        $this->assertDatabaseCount('listening_events', 2);
        $this->assertDatabaseCount('wishlist_entries', 1);
        $this->assertDatabaseCount('album_ratings', 0);
        Http::assertNothingSent();
    }

    public function test_history_is_paginated_and_deletion_is_owner_scoped(): void
    {
        $user = User::factory()->create();
        $other = User::factory()->create();
        $album = Album::factory()->create();
        $date = now()->subDay();
        $first = $user->listeningEvents()->create(['album_id' => $album->id, 'listened_at' => $date]);
        $second = $user->listeningEvents()->create(['album_id' => $album->id, 'listened_at' => $date]);
        $foreign = $other->listeningEvents()->create(['album_id' => $album->id, 'listened_at' => now()]);
        $this->actingAs($user, 'web');
        $this->getJson(self::API.'/listening?limit=1&user_id='.$other->id)->assertOk()
            ->assertJsonPath('data.0.id', $second->id)
            ->assertJsonPath('meta.total', 2)->assertJsonPath('meta.next_offset', 1);
        $this->getJson(self::API.'/listening?limit=1&offset=1')->assertOk()
            ->assertJsonPath('data.0.id', $first->id)->assertJsonPath('meta.next_offset', null);
        $this->deleteJson(self::API.'/listening/'.$foreign->id)->assertNotFound();
        $this->deleteJson(self::API.'/listening/'.$first->id)->assertNoContent();
        $this->deleteJson(self::API.'/listening/'.$first->id)->assertNotFound();
        $this->assertDatabaseHas('listening_events', ['id' => $foreign->id]);
        $this->assertDatabaseCount('listening_events', 2);
        Http::assertNothingSent();
    }

    public function test_invalid_inputs_are_rejected_before_provider_access(): void
    {
        $this->actingAs(User::factory()->create(), 'web');
        $url = self::API.'/listening/'.self::ALBUM;
        foreach (['tomorrow', '2025-01-01', '2025-02-30T12:00:00Z', '2025-01-01T12:00:00', now()->addDay()->toIso8601String(), null] as $date) {
            $this->postJson($url, ['listened_at' => $date])->assertUnprocessable();
        }
        foreach ([0, 11, 1.5, null, 'invalid'] as $score) {
            $this->putJson(self::API.'/ratings/'.self::ALBUM, ['score' => $score])->assertUnprocessable();
        }
        $this->postJson(self::API.'/listening/invalid')->assertUnprocessable();
        $this->putJson(self::API.'/ratings/invalid', ['score' => 8])->assertUnprocessable();
        $this->getJson(self::API.'/ratings/invalid')->assertUnprocessable();
        $this->deleteJson(self::API.'/ratings/invalid')->assertUnprocessable();
        $this->getJson(self::API.'/listening?offset=-1')->assertUnprocessable();
        $this->getJson(self::API.'/ratings?limit=101')->assertUnprocessable();
        $this->deleteJson(self::API.'/listening/999999999999999999999999')->assertStatus(405);
        $this->assertDatabaseCount('listening_events', 0);
        $this->assertDatabaseCount('album_ratings', 0);
        Http::assertNothingSent();
    }

    public function test_rating_upsert_preserves_identity_and_unchanged_timestamps(): void
    {
        $user = User::factory()->create();
        $album = Album::factory()->create(['last_synced_at' => now()->subDays(30)]);
        $this->actingAs($user, 'web');
        $url = self::API.'/ratings/'.$album->musicbrainz_id;
        $this->putJson($url, ['score' => 7])->assertOk()->assertJsonPath('data.score', 7);
        $original = $user->albumRatings()->sole();
        $this->travel(10)->seconds();
        $this->putJson($url, ['score' => 7])->assertOk();
        $this->assertTrue($original->updated_at->equalTo($original->fresh()->updated_at));
        $this->putJson($url, ['score' => 9])->assertOk()->assertJsonPath('data.score', 9);
        $updated = $user->albumRatings()->sole();
        $this->travelBack();
        $this->assertSame($original->id, $updated->id);
        $this->assertTrue($original->created_at->equalTo($updated->created_at));
        $this->assertTrue($updated->updated_at->greaterThan($original->updated_at));
        $this->assertSame(9, $updated->score);
        $this->assertDatabaseCount('album_ratings', 1);
        $this->assertDatabaseCount('listening_events', 0);
        Http::assertNothingSent();
    }

    public function test_ratings_are_owner_scoped_and_can_be_removed(): void
    {
        $user = User::factory()->create();
        $other = User::factory()->create();
        $album = Album::factory()->create();
        $other->albumRatings()->create(['album_id' => $album->id, 'score' => 10]);
        $this->actingAs($user, 'web');
        $url = self::API.'/ratings/'.$album->musicbrainz_id;
        $this->getJson($url)->assertOk()->assertJsonPath('data.score', null);
        $this->getJson(self::API.'/ratings?user_id='.$other->id)->assertOk()->assertJsonCount(0, 'data');
        $this->putJson($url, ['score' => 3, 'user_id' => $other->id])->assertOk();
        $this->getJson($url)->assertOk()->assertJsonPath('data.score', 3);
        $this->getJson(self::API.'/ratings')->assertOk()->assertJsonPath('data.0.score', 3)
            ->assertJsonMissingPath('data.0.user_id');
        $this->deleteJson($url)->assertNoContent();
        $this->deleteJson($url)->assertNoContent();
        $this->getJson($url)->assertOk()->assertJsonPath('data.score', null);
        $this->assertDatabaseHas('album_ratings', ['user_id' => $other->id, 'score' => 10]);
        $this->assertDatabaseCount('album_ratings', 1);
        Http::assertNothingSent();
    }

    public function test_ratings_list_has_stable_order_and_pagination(): void
    {
        $user = User::factory()->create();
        $this->actingAs($user, 'web');
        $this->freezeTime();
        $albums = Album::factory()->count(3)->create();
        foreach ($albums as $album) {
            $user->albumRatings()->create(['album_id' => $album->id, 'score' => 8]);
        }
        $this->getJson(self::API.'/ratings?limit=2')->assertOk()->assertJsonCount(2, 'data')
            ->assertJsonPath('data.0.album.mbid', $albums[2]->musicbrainz_id)
            ->assertJsonPath('meta.total', 3)->assertJsonPath('meta.next_offset', 2);
        $this->getJson(self::API.'/ratings?limit=2&offset=2')->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.album.mbid', $albums[0]->musicbrainz_id)->assertJsonPath('meta.next_offset', null);
        Http::assertNothingSent();
    }

    public function test_unknown_rating_reads_and_deletes_are_local(): void
    {
        $this->actingAs(User::factory()->create(), 'web');
        $url = self::API.'/ratings/'.self::ALBUM;
        $this->getJson($url)->assertOk()->assertJsonPath('data.score', null);
        $this->deleteJson($url)->assertNoContent();
        Http::assertNothingSent();
    }

    public function test_missing_album_is_imported_once_for_both_features(): void
    {
        Http::fake([self::URL.'/release-group/*' => Http::response([
            'id' => self::ALBUM,
            'title' => 'Example album',
            'artist-credit' => [[
                'name' => 'Example artist',
                'joinphrase' => '',
                'artist' => ['id' => '22222222-2222-4222-8222-222222222222', 'name' => 'Example artist'],
            ]],
        ])]);
        $this->actingAs(User::factory()->create(), 'web');
        $this->postJson(self::API.'/listening/'.strtoupper(self::ALBUM))->assertCreated()
            ->assertJsonPath('data.album.artists.0.credited_name', 'Example artist');
        $this->putJson(self::API.'/ratings/'.self::ALBUM, ['score' => 8])->assertOk();
        $this->assertDatabaseCount('albums', 1);
        $this->assertDatabaseCount('listening_events', 1);
        $this->assertDatabaseCount('album_ratings', 1);
        Http::assertSentCount(1);
    }

    public function test_failed_import_does_not_create_personal_activity(): void
    {
        Http::fake([self::URL.'/release-group/*' => Http::sequence()->push([], 404)->push([], 503, ['Retry-After' => '15'])]);
        $this->actingAs(User::factory()->create(), 'web');
        $this->postJson(self::API.'/listening/'.self::ALBUM)->assertNotFound();
        $this->putJson(self::API.'/ratings/'.self::ALBUM, ['score' => 8])->assertStatus(503)->assertHeader('Retry-After', '15');
        $this->assertDatabaseCount('listening_events', 0);
        $this->assertDatabaseCount('album_ratings', 0);
    }

    public function test_write_limit_is_shared_across_library_features(): void
    {
        $this->actingAs(User::factory()->create(), 'web');
        $album = Album::factory()->create();
        for ($i = 0; $i < 10; $i++) {
            $this->putJson(self::API.'/wishlist/'.$album->musicbrainz_id)->assertOk();
            $this->postJson(self::API.'/listening/'.$album->musicbrainz_id)->assertCreated();
            $this->putJson(self::API.'/ratings/'.$album->musicbrainz_id, ['score' => 8])->assertOk();
        }
        $this->postJson(self::API.'/listening/'.$album->musicbrainz_id)->assertStatus(429);
        $this->getJson(self::API.'/listening')->assertOk()->assertJsonPath('meta.total', 10);
        Http::assertNothingSent();
    }
}
