<?php

namespace Tests\Feature;

use App\Models\Release;
use App\Models\ReleaseMedium;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class CollectionApiTest extends TestCase
{
    use RefreshDatabase;

    private const API = '/api/v1/library/collection';

    private const MBID = '11111111-1111-4111-8111-111111111111';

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
        $this->getJson(self::API)->assertUnauthorized();
        $this->getJson(self::API.'/1')->assertUnauthorized();
        $this->postJson(self::API.'/releases/'.self::MBID)->assertUnauthorized();
        $this->patchJson(self::API.'/1', ['notes' => 'Changed'])->assertUnauthorized();
        $this->deleteJson(self::API.'/1')->assertUnauthorized();
        Http::assertNothingSent();
    }

    public function test_multiple_copies_of_same_edition_remain_independent(): void
    {
        $user = User::factory()->create();
        $release = Release::factory()->create(['last_synced_at' => now()->subDays(30)]);
        ReleaseMedium::factory()->create(['release_id' => $release->id]);
        $this->actingAs($user, 'web');
        $url = self::API.'/releases/'.$release->musicbrainz_id;
        $first = $this->postJson($url, ['acquired_on' => '2025-01-01', 'notes' => 'First copy'])->assertCreated()
            ->assertJsonPath('data.release.mbid', $release->musicbrainz_id)
            ->assertJsonPath('data.release.album.mbid', $release->album->musicbrainz_id)
            ->assertJsonPath('data.release.media.0.format', 'CD')
            ->assertJsonMissingPath('data.release.media.0.tracks')
            ->assertJsonMissingPath('data.user_id')->json('data.id');
        $second = $this->postJson($url)->assertCreated()->assertJsonPath('data.notes', null)->json('data.id');
        $this->assertNotSame($first, $second);
        $this->assertDatabaseCount('collection_items', 2);
        $this->assertDatabaseCount('wishlist_entries', 0);
        $this->assertDatabaseCount('listening_events', 0);
        $this->assertDatabaseCount('album_ratings', 0);
        $this->getJson(self::API.'/'.$first)->assertOk()->assertJsonPath('data.notes', 'First copy');
        Http::assertNothingSent();
    }

    public function test_search_filters_the_owned_collection_before_paginating(): void
    {
        $user = User::factory()->create();
        $other = User::factory()->create();
        $match = Release::factory()->create(['title' => 'Significant Edition']);
        $different = Release::factory()->create(['title' => 'Another Pressing']);
        $first = $user->collectionItems()->create(['release_id' => $match->id]);
        $second = $user->collectionItems()->create(['release_id' => $match->id]);
        $user->collectionItems()->create(['release_id' => $different->id]);
        $other->collectionItems()->create(['release_id' => $match->id]);
        $this->actingAs($user, 'web');

        $this->getJson(self::API.'?q=significant&limit=1&sort=oldest')->assertOk()
            ->assertJsonPath('meta.total', 2)->assertJsonPath('meta.next_offset', 1)
            ->assertJsonPath('data.0.id', $first->id);
        $this->getJson(self::API.'?q=significant&limit=1&offset=1&sort=oldest')->assertOk()
            ->assertJsonPath('meta.next_offset', null)->assertJsonPath('data.0.id', $second->id);
        $this->getJson(self::API.'?q=%25')->assertOk()->assertJsonPath('meta.total', 0);
        $this->getJson(self::API.'?q=significant&offset=10025')->assertOk()
            ->assertJsonPath('meta.total', 2)->assertJsonPath('meta.next_offset', null)->assertJsonCount(0, 'data');
        Http::assertNothingSent();
    }

    public function test_reads_updates_and_deletes_are_owner_scoped(): void
    {
        $user = User::factory()->create();
        $other = User::factory()->create();
        $release = Release::factory()->create();
        $owned = $user->collectionItems()->create(['release_id' => $release->id]);
        $foreign = $other->collectionItems()->create(['release_id' => $release->id, 'notes' => 'Private']);
        $this->actingAs($user, 'web');
        $this->getJson(self::API.'?user_id='.$other->id)->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $owned->id);
        $this->getJson(self::API.'/'.$foreign->id)->assertNotFound();
        $this->patchJson(self::API.'/'.$foreign->id, ['notes' => 'Overwrite'])->assertNotFound();
        $this->deleteJson(self::API.'/'.$foreign->id)->assertNotFound();
        $this->deleteJson(self::API.'/'.$owned->id)->assertNoContent();
        $this->deleteJson(self::API.'/'.$owned->id)->assertNotFound();
        $this->assertDatabaseHas('collection_items', ['id' => $foreign->id, 'notes' => 'Private']);
        $this->assertDatabaseCount('collection_items', 1);
        $this->assertDatabaseHas('releases', ['id' => $release->id]);
        Http::assertNothingSent();
    }

    public function test_pagination_and_release_filter(): void
    {
        $user = User::factory()->create();
        $this->actingAs($user, 'web');
        $this->freezeTime();
        $cd = Release::factory()->create();
        $vinyl = Release::factory()->create(['album_id' => $cd->album_id]);
        $first = $user->collectionItems()->create(['release_id' => $cd->id]);
        $second = $user->collectionItems()->create(['release_id' => $cd->id]);
        $third = $user->collectionItems()->create(['release_id' => $vinyl->id]);
        $this->getJson(self::API.'?limit=2')->assertOk()->assertJsonPath('data.0.id', $third->id)
            ->assertJsonPath('data.1.id', $second->id)->assertJsonPath('meta.total', 3)->assertJsonPath('meta.next_offset', 2);
        $this->getJson(self::API.'?limit=2&offset=2')->assertOk()->assertJsonPath('data.0.id', $first->id)->assertJsonPath('meta.next_offset', null);
        $this->getJson(self::API.'?release_mbid='.strtoupper($cd->musicbrainz_id))->assertOk()
            ->assertJsonCount(2, 'data')->assertJsonPath('meta.total', 2);
        $this->getJson(self::API.'?release_mbid='.self::MBID)->assertOk()->assertJsonCount(0, 'data');
        Http::assertNothingSent();
    }

    public function test_patch_updates_only_supplied_metadata_and_can_clear_fields(): void
    {
        $user = User::factory()->create();
        $release = Release::factory()->create();
        $item = $user->collectionItems()->create(['release_id' => $release->id, 'notes' => 'Original', 'acquired_on' => '2025-01-01']);
        $this->actingAs($user, 'web');
        $url = self::API.'/'.$item->id;
        $this->travel(10)->seconds();
        $this->patchJson($url, ['notes' => 'Updated'])->assertOk()->assertJsonPath('data.notes', 'Updated')
            ->assertJsonPath('data.acquired_on', '2025-01-01');
        $updated = $item->fresh();
        $this->travel(10)->seconds();
        $this->patchJson($url, ['notes' => 'Updated'])->assertOk();
        $this->assertTrue($updated->updated_at->equalTo($item->fresh()->updated_at));
        $this->patchJson($url, ['notes' => null, 'acquired_on' => null])->assertOk()
            ->assertJsonPath('data.notes', null)->assertJsonPath('data.acquired_on', null);
        $this->assertSame($release->id, $item->fresh()->release_id);
        $this->assertTrue($item->created_at->equalTo($item->fresh()->created_at));
        $this->travelBack();
        Http::assertNothingSent();
    }

    public function test_invalid_parameters_and_owner_overrides_are_rejected(): void
    {
        $this->actingAs(User::factory()->create(), 'web');
        $url = self::API.'/releases/'.self::MBID;
        $this->postJson(self::API.'/releases/invalid')->assertUnprocessable();
        foreach (['tomorrow', '2025-02-30', now()->addDay()->toDateString(), '2025-01-01T10:00:00Z'] as $date) {
            $this->postJson($url, ['acquired_on' => $date])->assertUnprocessable();
        }
        $this->postJson($url, ['notes' => str_repeat('x', 2001)])->assertUnprocessable();
        $this->postJson($url, ['user_id' => 123])->assertUnprocessable();
        $this->patchJson(self::API.'/1', ['release_id' => 123])->assertUnprocessable();
        $this->patchJson(self::API.'/1', ['release_id' => null])->assertUnprocessable();
        $this->getJson(self::API.'?limit=101')->assertUnprocessable();
        $this->getJson(self::API.'?offset=-1')->assertUnprocessable();
        $this->getJson(self::API.'?release_mbid=invalid')->assertUnprocessable();
        $this->getJson(self::API.'/999999999999999999999999')->assertNotFound();
        $this->assertDatabaseCount('collection_items', 0);
        Http::assertNothingSent();
    }

    public function test_missing_release_is_imported_once_and_reused(): void
    {
        Http::fake([self::URL.'/release/*' => Http::response([
            'id' => self::MBID,
            'title' => 'CD edition',
            'release-group' => [
                'id' => '22222222-2222-4222-8222-222222222222',
                'title' => 'Album',
                'artist-credit' => [[
                    'name' => 'Artist', 'joinphrase' => '',
                    'artist' => ['id' => '33333333-3333-4333-8333-333333333333', 'name' => 'Artist'],
                ]],
            ],
            'media' => [[
                'position' => 1, 'format' => 'CD', 'track-count' => 1,
                'tracks' => [[
                    'id' => '44444444-4444-4444-8444-444444444444', 'position' => 1, 'number' => '1', 'title' => 'Track',
                    'recording' => ['id' => '55555555-5555-4555-8555-555555555555', 'title' => 'Track'],
                ]],
            ]],
        ])]);
        $this->actingAs(User::factory()->create(), 'web');
        $this->postJson(self::API.'/releases/'.strtoupper(self::MBID))->assertCreated()
            ->assertJsonPath('data.release.album.artists.0.credited_name', 'Artist');
        $this->postJson(self::API.'/releases/'.self::MBID)->assertCreated();
        $this->assertDatabaseCount('releases', 1);
        $this->assertDatabaseCount('collection_items', 2);
        Http::assertSentCount(1);
    }

    public function test_failed_import_does_not_create_collection_items(): void
    {
        Http::fake([self::URL.'/release/*' => Http::sequence()->push([], 404)->push([], 503, ['Retry-After' => '15'])]);
        $this->actingAs(User::factory()->create(), 'web');
        $url = self::API.'/releases/'.self::MBID;
        $this->postJson($url)->assertNotFound();
        $this->postJson($url)->assertStatus(503)->assertHeader('Retry-After', '15');
        $this->assertDatabaseCount('collection_items', 0);
    }

    public function test_write_limit_is_shared_with_wishlist(): void
    {
        $this->actingAs(User::factory()->create(), 'web');
        $release = Release::factory()->create();
        for ($i = 0; $i < 15; $i++) {
            $this->putJson('/api/v1/library/wishlist/'.$release->album->musicbrainz_id)->assertOk();
            $this->postJson(self::API.'/releases/'.$release->musicbrainz_id)->assertCreated();
        }
        $this->postJson(self::API.'/releases/'.$release->musicbrainz_id)->assertStatus(429);
        $this->getJson(self::API)->assertOk()->assertJsonPath('meta.total', 15);
        Http::assertNothingSent();
    }
}
