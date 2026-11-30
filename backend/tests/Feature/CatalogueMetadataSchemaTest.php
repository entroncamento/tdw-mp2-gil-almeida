<?php

namespace Tests\Feature;

use App\Models\Album;
use App\Models\Release;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class CatalogueMetadataSchemaTest extends TestCase
{
    use RefreshDatabase;

    protected function beforeRefreshingDatabase(): void
    {
        $this->assertTrue(app()->environment('testing'));
        $this->assertSame('pgsql', DB::connection()->getDriverName());
        $this->assertSame('rotation_test', DB::selectOne('SELECT current_database() AS name')->name);
    }

    private function genre(): int
    {
        return DB::table('genres')->insertGetId([
            'name' => 'alternative rock',
        ]);
    }

    private function label(): int
    {
        return DB::table('labels')->insertGetId([
            'musicbrainz_id' => '11111111-1111-4111-8111-111111111111',
            'name' => 'Synthetic label',
        ]);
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

    public function test_genre_is_shared_but_vote_count_belongs_to_album(): void
    {
        $first = Album::factory()->create();
        $second = Album::factory()->create();
        $genre = $this->genre();

        DB::table('album_genres')->insert([
            ['album_id' => $first->id, 'genre_id' => $genre, 'vote_count' => 12],
            ['album_id' => $second->id, 'genre_id' => $genre, 'vote_count' => -2],
        ]);

        $this->assertDatabaseCount('genres', 1);
        $this->assertDatabaseCount('album_genres', 2);
        $this->assertDatabaseHas('album_genres', ['album_id' => $second->id, 'vote_count' => -2]);
        $this->assertSqlState('23505', fn () => DB::table('album_genres')->insert([
            'album_id' => $first->id, 'genre_id' => $genre, 'vote_count' => 1,
        ]));
    }

    public function test_catalogue_numbers_belong_to_release_label_associations(): void
    {
        $album = Album::factory()->create();
        $first = Release::factory()->create(['album_id' => $album->id]);
        $second = Release::factory()->create(['album_id' => $album->id]);
        $label = $this->label();

        DB::table('release_labels')->insert([
            ['release_id' => $first->id, 'label_id' => $label, 'position' => 0, 'catalogue_number' => '001'],
            ['release_id' => $first->id, 'label_id' => $label, 'position' => 1, 'catalogue_number' => '002'],
            ['release_id' => $second->id, 'label_id' => $label, 'position' => 0, 'catalogue_number' => '003'],
        ]);

        $this->assertDatabaseCount('labels', 1);
        $this->assertDatabaseCount('release_labels', 3);
        $this->assertDatabaseHas('release_labels', ['release_id' => $first->id, 'catalogue_number' => '001']);
        $this->assertSqlState('23505', fn () => DB::table('release_labels')->insert([
            'release_id' => $first->id, 'label_id' => $label, 'position' => 0,
        ]));
    }

    public function test_incomplete_label_information_can_be_preserved(): void
    {
        $release = Release::factory()->create();
        $label = $this->label();

        DB::table('release_labels')->insert([
            ['release_id' => $release->id, 'label_id' => null, 'position' => 0, 'catalogue_number' => 'UNKNOWN-01'],
            ['release_id' => $release->id, 'label_id' => $label, 'position' => 1, 'catalogue_number' => null],
        ]);

        $this->assertDatabaseHas('release_labels', ['release_id' => $release->id, 'label_id' => null, 'catalogue_number' => 'UNKNOWN-01']);
        $this->assertDatabaseHas('release_labels', ['release_id' => $release->id, 'label_id' => $label, 'catalogue_number' => null]);
    }

    public function test_deleting_album_cascades_associations_but_preserves_shared_metadata(): void
    {
        $album = Album::factory()->create();
        $release = Release::factory()->create(['album_id' => $album->id]);
        $genre = $this->genre();
        $label = $this->label();

        DB::table('album_genres')->insert(['album_id' => $album->id, 'genre_id' => $genre, 'vote_count' => 1]);
        DB::table('release_labels')->insert(['release_id' => $release->id, 'label_id' => $label, 'position' => 0]);

        $album->delete();

        $this->assertDatabaseCount('album_genres', 0);
        $this->assertDatabaseCount('release_labels', 0);
        $this->assertDatabaseCount('genres', 1);
        $this->assertDatabaseCount('labels', 1);
    }

    public function test_new_metadata_timestamps_are_nullable_and_independent(): void
    {
        $album = Album::factory()->create();
        $release = Release::factory()->create(['album_id' => $album->id]);
        $this->assertNull($album->fresh()->genres_synced_at);
        $this->assertNull($release->fresh()->labels_synced_at);

        DB::table('albums')->where('id', $album->id)->update(['genres_synced_at' => now()]);

        $this->assertNotNull($album->fresh()->genres_synced_at);
        $this->assertNull($release->fresh()->labels_synced_at);
    }
}
