<?php

namespace Tests\Feature;

use App\Models\Album;
use App\Models\Release;
use App\Models\User;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class PersonalLibrarySchemaTest extends TestCase
{
    use RefreshDatabase;

    protected function beforeRefreshingDatabase(): void
    {
        $this->assertTrue(app()->environment('testing'));
        $this->assertSame('pgsql', DB::connection()->getDriverName());
        $this->assertSame('rotation_test', DB::selectOne('SELECT current_database() AS name')->name);
    }

    private function assertSqlState(string $state, callable $operation): void
    {
        try {
            DB::transaction($operation);
        } catch (QueryException $exception) {
            $this->assertSame($state, $exception->errorInfo[0]);

            return;
        }

        $this->fail('Expected SQLSTATE '.$state);
    }

    public function test_wishlist_has_one_entry_per_user_and_album(): void
    {
        $first = User::factory()->create();
        $second = User::factory()->create();
        $album = Album::factory()->create();

        $entry = $first->wishlistEntries()->create(['album_id' => $album->id]);
        $second->wishlistEntries()->create(['album_id' => $album->id]);
        $this->assertTrue($entry->album->is($album));
        $this->assertTrue($entry->user->is($first));
        $this->assertCount(1, $first->wishlistEntries);
        $this->assertDatabaseCount('wishlist_entries', 2);
        $this->assertSqlState('23505', fn () => $first->wishlistEntries()->create(['album_id' => $album->id]));
    }

    public function test_listening_history_preserves_repeat_listens(): void
    {
        $user = User::factory()->create();
        $album = Album::factory()->create();
        $first = $user->listeningEvents()->create(['album_id' => $album->id, 'listened_at' => '2026-11-28 12:00:00+00']);
        $second = $user->listeningEvents()->create(['album_id' => $album->id, 'listened_at' => '2026-11-29 12:00:00+00']);

        $this->assertNotSame($first->id, $second->id);
        $this->assertTrue($first->album->is($album));
        $this->assertTrue($first->user->is($user));
        $this->assertSame([$second->id, $first->id], $user->listeningEvents()->orderByDesc('listened_at')->pluck('id')->all());
        $this->assertSame('2026-11-28', $first->fresh()->listened_at->toDateString());
    }

    public function test_rating_is_unique_per_user_and_album_and_can_be_updated(): void
    {
        $first = User::factory()->create();
        $second = User::factory()->create();
        $album = Album::factory()->create();
        $rating = $first->albumRatings()->create(['album_id' => $album->id, 'score' => 8]);
        $second->albumRatings()->create(['album_id' => $album->id, 'score' => 3]);
        $rating->update(['score' => 9]);

        $this->assertSame(9, $rating->fresh()->score);
        $this->assertTrue($rating->album->is($album));
        $this->assertTrue($rating->user->is($first));
        $this->assertDatabaseCount('album_ratings', 2);
        $this->assertSqlState('23505', fn () => $first->albumRatings()->create(['album_id' => $album->id, 'score' => 4]));
    }

    public function test_database_rejects_ratings_outside_scale(): void
    {
        $user = User::factory()->create();
        $album = Album::factory()->create();
        foreach ([0, 11, -1] as $score) {
            $this->assertSqlState('23514', fn () => $user->albumRatings()->create(['album_id' => $album->id, 'score' => $score]));
        }

        $rating = $user->albumRatings()->create(['album_id' => $album->id, 'score' => 1]);
        $rating->update(['score' => 10]);
        $this->assertSame(10, $rating->fresh()->score);
        $this->assertSqlState('23514', fn () => $rating->update(['score' => 11]));
        $this->assertSame(10, $rating->fresh()->score);
    }

    public function test_collection_preserves_editions_and_multiple_copies(): void
    {
        $user = User::factory()->create();
        $album = Album::factory()->create();
        $first = Release::factory()->create(['album_id' => $album->id]);
        $second = Release::factory()->create(['album_id' => $album->id]);

        $copy = $user->collectionItems()->create(['release_id' => $first->id, 'acquired_on' => '2026-11-29', 'notes' => 'First copy']);
        $duplicate = $user->collectionItems()->create(['release_id' => $first->id]);
        $user->collectionItems()->create(['release_id' => $second->id]);
        $this->assertNotSame($copy->id, $duplicate->id);
        $this->assertTrue($copy->release->is($first));
        $this->assertTrue($copy->user->is($user));
        $this->assertTrue($copy->release->album->is($album));
        $this->assertSame('2026-11-29', $copy->fresh()->acquired_on->toDateString());
        $this->assertNull($duplicate->fresh()->acquired_on);
        $this->assertDatabaseCount('collection_items', 3);
    }

    public function test_wishlist_history_rating_and_collection_can_coexist(): void
    {
        $user = User::factory()->create();
        $album = Album::factory()->create();
        $release = Release::factory()->create(['album_id' => $album->id]);
        $entry = $user->wishlistEntries()->create(['album_id' => $album->id]);
        $user->listeningEvents()->create(['album_id' => $album->id, 'listened_at' => now()]);
        $user->albumRatings()->create(['album_id' => $album->id, 'score' => 10]);
        $user->collectionItems()->create(['release_id' => $release->id]);

        $entry->delete();
        $this->assertDatabaseCount('wishlist_entries', 0);
        $this->assertDatabaseCount('listening_events', 1);
        $this->assertDatabaseCount('album_ratings', 1);
        $this->assertDatabaseCount('collection_items', 1);
    }

    public function test_foreign_keys_reject_unknown_users_albums_and_releases(): void
    {
        $user = User::factory()->create();
        $album = Album::factory()->create();
        $this->assertSqlState('23503', fn () => DB::table('wishlist_entries')->insert(['user_id' => -1, 'album_id' => $album->id]));
        $this->assertSqlState('23503', fn () => $user->wishlistEntries()->create(['album_id' => -1]));
        $this->assertSqlState('23503', fn () => $user->listeningEvents()->create(['album_id' => -1, 'listened_at' => now()]));
        $this->assertSqlState('23503', fn () => $user->albumRatings()->create(['album_id' => -1, 'score' => 7]));
        $this->assertSqlState('23503', fn () => $user->collectionItems()->create(['release_id' => -1]));
    }

    public function test_user_deletion_cascades_only_own_library_rows(): void
    {
        $first = User::factory()->create();
        $second = User::factory()->create();
        $album = Album::factory()->create();
        $release = Release::factory()->create(['album_id' => $album->id]);
        foreach ([$first, $second] as $user) {
            $user->wishlistEntries()->create(['album_id' => $album->id]);
            $user->listeningEvents()->create(['album_id' => $album->id, 'listened_at' => now()]);
            $user->albumRatings()->create(['album_id' => $album->id, 'score' => 7]);
            $user->collectionItems()->create(['release_id' => $release->id]);
        }

        $first->delete();
        foreach (['wishlist_entries', 'listening_events', 'album_ratings', 'collection_items'] as $table) {
            $this->assertDatabaseCount($table, 1);
            $this->assertDatabaseHas($table, ['user_id' => $second->id]);
        }
        $this->assertDatabaseHas('albums', ['id' => $album->id]);
        $this->assertDatabaseHas('releases', ['id' => $release->id]);
    }

    public function test_catalogue_deletion_cannot_erase_personal_library(): void
    {
        $user = User::factory()->create();
        $album = Album::factory()->create();
        $release = Release::factory()->create(['album_id' => $album->id]);
        $entry = $user->wishlistEntries()->create(['album_id' => $album->id]);
        $this->assertSqlState('23001', fn () => $album->delete());
        $entry->delete();
        $user->collectionItems()->create(['release_id' => $release->id]);
        $this->assertSqlState('23001', fn () => $release->delete());
        $this->assertSqlState('23001', fn () => $album->delete());
        $this->assertDatabaseHas('albums', ['id' => $album->id]);
        $this->assertDatabaseHas('releases', ['id' => $release->id]);
        $this->assertDatabaseCount('collection_items', 1);
    }

    public function test_owner_is_assigned_by_relationship_not_mass_assignment(): void
    {
        $first = User::factory()->create();
        $second = User::factory()->create();
        $album = Album::factory()->create();
        $entry = $first->wishlistEntries()->create(['user_id' => $second->id, 'album_id' => $album->id]);

        $this->assertSame($first->id, $entry->user_id);
        $this->assertFalse($entry->isFillable('user_id'));
        $this->assertFalse($first->listeningEvents()->getRelated()->isFillable('user_id'));
        $this->assertFalse($first->albumRatings()->getRelated()->isFillable('user_id'));
        $this->assertFalse($first->collectionItems()->getRelated()->isFillable('user_id'));
    }
}
