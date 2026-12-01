<?php

namespace Tests\Feature;

use App\Models\Album;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class WishlistApiTest extends TestCase
{
    use RefreshDatabase;

    private const API = '/api/v1/library/wishlist';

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
        Http::fake();
        $url = self::API.'/'.self::ALBUM;
        $this->getJson(self::API)->assertUnauthorized();
        $this->getJson($url)->assertUnauthorized();
        $this->putJson($url)->assertUnauthorized();
        $this->deleteJson($url)->assertUnauthorized();
        Http::assertNothingSent();
    }

    public function test_account_precondition_prevents_reads_and_writes_after_session_switch(): void
    {
        Http::fake();
        $owner = User::factory()->create();
        $other = User::factory()->create();
        $album = Album::factory()->create();
        $this->actingAs($other, 'web');
        $headers = ['X-Rotation-Account' => (string) $owner->id];
        $this->getJson(self::API, $headers)->assertStatus(409)->assertJsonPath('error.code', 'account_changed');
        $this->putJson(self::API.'/'.$album->musicbrainz_id, [], $headers)->assertStatus(409);
        $this->assertDatabaseCount('wishlist_entries', 0);
        Http::assertNothingSent();
    }

    public function test_matching_account_precondition_does_not_replace_authentication(): void
    {
        Http::fake();
        $user = User::factory()->create();
        $headers = ['X-Rotation-Account' => (string) $user->id];
        $this->getJson(self::API, $headers)->assertUnauthorized();
        $this->actingAs($user, 'web');
        $this->getJson(self::API, $headers)->assertOk()->assertJsonCount(0, 'data');
        Http::assertNothingSent();
    }

    public function test_put_is_idempotent_and_preserves_original_timestamp_without_refresh(): void
    {
        Http::fake();
        $user = User::factory()->create();
        $album = Album::factory()->create(['last_synced_at' => now()->subDays(30)]);
        $this->actingAs($user, 'web');
        $url = self::API.'/'.$album->musicbrainz_id;
        $this->putJson($url)->assertOk()->assertJsonPath('data.saved', true);
        $entry = $user->wishlistEntries()->sole();
        $this->travel(10)->seconds();
        $this->putJson($url)->assertOk()->assertJsonPath('data.saved', true);
        $this->travelBack();
        $this->assertDatabaseCount('wishlist_entries', 1);
        $this->assertSame($entry->id, $user->wishlistEntries()->sole()->id);
        $this->assertTrue($entry->created_at->equalTo($entry->fresh()->created_at));
        $this->assertTrue($entry->updated_at->equalTo($entry->fresh()->updated_at));
        Http::assertNothingSent();
    }

    public function test_list_state_and_delete_are_scoped_to_authenticated_user(): void
    {
        Http::fake();
        $owner = User::factory()->create();
        $other = User::factory()->create();
        $album = Album::factory()->create();
        $other->wishlistEntries()->create(['album_id' => $album->id]);
        $url = self::API.'/'.$album->musicbrainz_id;
        $this->actingAs($owner, 'web');
        $this->getJson(self::API.'?user_id='.$other->id)->assertOk()->assertJsonCount(0, 'data');
        $this->getJson($url)->assertOk()->assertJsonPath('data.saved', false);
        $this->deleteJson($url)->assertNoContent();
        $this->putJson($url, ['user_id' => $other->id])->assertOk()->assertJsonPath('data.saved', true);
        $this->assertDatabaseCount('wishlist_entries', 2);
        $this->getJson(self::API)->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.album.mbid', $album->musicbrainz_id)
            ->assertJsonMissingPath('data.0.user_id')
            ->assertJsonMissingPath('data.0.album.id');
        $this->deleteJson($url)->assertNoContent();
        $this->deleteJson($url)->assertNoContent();
        $this->getJson($url)->assertOk()->assertJsonPath('data.saved', false);
        $this->assertDatabaseCount('wishlist_entries', 1);
        $this->assertDatabaseHas('wishlist_entries', ['user_id' => $other->id, 'album_id' => $album->id]);
        Http::assertNothingSent();
    }

    public function test_list_is_paginated_and_ordered_with_tie_breaker(): void
    {
        Http::fake();
        $user = User::factory()->create();
        $this->actingAs($user, 'web');
        $this->freezeTime();
        $albums = Album::factory()->count(3)->create();
        foreach ($albums as $album) {
            $user->wishlistEntries()->create(['album_id' => $album->id]);
        }
        $this->getJson(self::API.'?limit=2&offset=0')->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('data.0.album.mbid', $albums[2]->musicbrainz_id)
            ->assertJsonPath('data.1.album.mbid', $albums[1]->musicbrainz_id)
            ->assertJsonPath('meta.total', 3)
            ->assertJsonPath('meta.next_offset', 2);
        $this->getJson(self::API.'?limit=2&offset=2')->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.album.mbid', $albums[0]->musicbrainz_id)
            ->assertJsonPath('meta.next_offset', null);
        $this->getJson(self::API.'?offset=3')->assertOk()->assertJsonCount(0, 'data');
        Http::assertNothingSent();
    }

    public function test_unknown_state_and_delete_do_not_contact_provider(): void
    {
        Http::fake();
        $this->actingAs(User::factory()->create(), 'web');
        $url = self::API.'/'.self::ALBUM;
        $this->getJson($url)->assertOk()->assertJsonPath('data.saved', false);
        $this->deleteJson($url)->assertNoContent();
        Http::assertNothingSent();
    }

    public function test_missing_album_is_imported_before_saving(): void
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
        $this->putJson(self::API.'/'.strtoupper(self::ALBUM))->assertOk()->assertJsonPath('data.mbid', self::ALBUM);
        $this->putJson(self::API.'/'.self::ALBUM)->assertOk();
        $this->getJson(self::API)->assertOk()->assertJsonPath('data.0.album.title', 'Example album')
            ->assertJsonPath('data.0.album.artists.0.credited_name', 'Example artist');
        $this->assertDatabaseCount('albums', 1);
        $this->assertDatabaseCount('wishlist_entries', 1);
        Http::assertSentCount(1);
    }

    public function test_missing_upstream_album_returns_404_without_wishlist_row(): void
    {
        Http::fake([self::URL.'/release-group/*' => Http::response([], 404)]);
        $this->actingAs(User::factory()->create(), 'web');
        $this->putJson(self::API.'/'.self::ALBUM)->assertNotFound()->assertJsonPath('error.code', 'not_found');
        $this->assertDatabaseCount('wishlist_entries', 0);
    }

    public function test_upstream_unavailable_returns_retry_after_without_wishlist_row(): void
    {
        Http::fake([self::URL.'/release-group/*' => Http::response([], 503, ['Retry-After' => '15'])]);
        $this->actingAs(User::factory()->create(), 'web');
        $this->putJson(self::API.'/'.self::ALBUM)->assertStatus(503)->assertHeader('Retry-After', '15')
            ->assertJsonPath('error.code', 'catalogue_unavailable');
        $this->assertDatabaseCount('wishlist_entries', 0);
    }

    public function test_invalid_parameters_do_not_contact_provider(): void
    {
        Http::fake();
        $this->actingAs(User::factory()->create(), 'web');
        $this->getJson(self::API.'?limit=101')->assertUnprocessable();
        $this->getJson(self::API.'?offset=-1')->assertUnprocessable();
        $this->getJson(self::API.'/invalid')->assertUnprocessable();
        $this->putJson(self::API.'/invalid')->assertUnprocessable();
        $this->deleteJson(self::API.'/invalid')->assertUnprocessable();
        Http::assertNothingSent();
    }

    public function test_write_rate_limit_is_shared_between_put_and_delete(): void
    {
        Http::fake();
        $this->actingAs(User::factory()->create(), 'web');
        $album = Album::factory()->create();
        $url = self::API.'/'.$album->musicbrainz_id;
        for ($i = 0; $i < 15; $i++) {
            $this->putJson($url)->assertOk();
            $this->deleteJson($url)->assertNoContent();
        }
        $this->putJson($url)->assertStatus(429)->assertHeader('Retry-After');
        $this->getJson($url)->assertOk()->assertJsonPath('data.saved', false);
        Http::assertNothingSent();
    }
}
