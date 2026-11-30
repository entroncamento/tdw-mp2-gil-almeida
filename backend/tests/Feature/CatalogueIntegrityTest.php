<?php

namespace Tests\Feature;

use App\Models\Album;
use App\Models\Artist;
use App\Models\Recording;
use App\Models\Release;
use App\Models\ReleaseMedium;
use App\Models\Track;
use Closure;
use Database\Seeders\CatalogueSeeder;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class CatalogueIntegrityTest extends TestCase
{
    use RefreshDatabase;

    protected function beforeRefreshingDatabase(): void
    {
        $this->assertTrue(app()->environment('testing'));

        $this->assertSame(
            'pgsql',
            DB::connection()->getDriverName()
        );

        $this->assertSame(
            'rotation_test',
            DB::selectOne('SELECT current_database() AS name')->name
        );
    }

    public function test_catalogue_seeder_creates_consistent_data(): void
    {
        $this->seed(CatalogueSeeder::class);

        $this->assertDatabaseCount('artists', 5);
        $this->assertDatabaseCount('albums', 20);
        $this->assertDatabaseCount('album_artists', 20);
        $this->assertDatabaseCount('releases', 40);
        $this->assertDatabaseCount('release_media', 40);
        $this->assertDatabaseCount('recordings', 200);
        $this->assertDatabaseCount('tracks', 400);

        $album = Album::with(
            'releases.media.tracks'
        )->firstOrFail();

        $this->assertCount(2, $album->releases);

        $recordings = $album->releases->map(
            fn ($release) => $release->media
                ->first()
                ->tracks
                ->pluck('recording_id')
                ->all()
        );

        $this->assertCount(10, $recordings[0]);
        $this->assertSame($recordings[0], $recordings[1]);
    }

    public function test_artist_credits_preserve_order(): void
    {
        $album = Album::factory()->create();

        $first = Artist::factory()->create();
        $second = Artist::factory()->create();

        $album->artists()->attach($second->id, [
            'position' => 1,
            'credited_name' => $second->name,
            'join_phrase' => '',
        ]);

        $album->artists()->attach($first->id, [
            'position' => 0,
            'credited_name' => $first->name,
            'join_phrase' => ' & ',
        ]);

        $this->assertSame(
            [$first->id, $second->id],
            $album->artists->modelKeys()
        );
    }

    public function test_duplicate_album_mbid_is_rejected(): void
    {
        $album = Album::factory()->create();

        $this->assertSqlState('23505', fn () => Album::factory()->create([
            'musicbrainz_id' => $album->musicbrainz_id,
        ])
        );

        $this->assertDatabaseCount('albums', 1);
    }

    public function test_release_requires_an_existing_album(): void
    {
        $this->assertSqlState('23503', fn () => Release::factory()->create([
            'album_id' => -1,
        ])
        );

        $this->assertDatabaseCount('releases', 0);
    }

    public function test_duplicate_positions_are_rejected(): void
    {
        $medium = ReleaseMedium::factory()->create();

        $this->assertSqlState('23505', fn () => ReleaseMedium::factory()->create([
            'release_id' => $medium->release_id,
            'position' => $medium->position,
        ])
        );

        $track = Track::factory()->create([
            'medium_id' => $medium->id,
        ]);

        $this->assertSqlState('23505', fn () => Track::factory()->create([
            'medium_id' => $medium->id,
            'position' => $track->position,
        ])
        );

        $this->assertDatabaseCount('release_media', 1);
        $this->assertDatabaseCount('tracks', 1);
    }

    public function test_deleting_release_preserves_recording(): void
    {
        $track = Track::factory()->create();

        $medium = $track->medium;
        $release = $medium->release;

        $recordingId = $track->recording_id;

        $otherTrack = Track::factory()->create([
            'recording_id' => $recordingId,
        ]);

        $release->delete();

        $this->assertDatabaseMissing('releases', [
            'id' => $release->id,
        ]);

        $this->assertDatabaseMissing('release_media', [
            'id' => $medium->id,
        ]);

        $this->assertDatabaseMissing('tracks', [
            'id' => $track->id,
        ]);

        $this->assertDatabaseHas('recordings', [
            'id' => $recordingId,
        ]);

        $this->assertDatabaseHas('tracks', [
            'id' => $otherTrack->id,
        ]);
    }

    public function test_referenced_recording_cannot_be_deleted(): void
    {
        $track = Track::factory()->create();

        $recording = Recording::findOrFail(
            $track->recording_id
        );

        $this->assertSqlState(
            '23001',
            fn () => $recording->delete()
        );

        $this->assertDatabaseHas('recordings', [
            'id' => $recording->id,
        ]);
    }

    public function test_eager_loading_avoids_n_plus_one_queries(): void
    {
        $this->seed(CatalogueSeeder::class);

        DB::enableQueryLog();

        try {
            DB::flushQueryLog();

            $albums = Album::all();

            $albums->each(
                fn ($album) => $album->artists->count()
            );

            $this->assertCount(21, DB::getQueryLog());

            DB::flushQueryLog();

            $albums = Album::with('artists')->get();

            $albums->each(
                fn ($album) => $album->artists->count()
            );

            $this->assertCount(2, DB::getQueryLog());
        } finally {
            DB::disableQueryLog();
            DB::flushQueryLog();
        }
    }

    private function assertSqlState(
        string $expected,
        Closure $operation
    ): void {
        try {
            DB::transaction($operation);

            $this->fail(
                'Expected database constraint violation.'
            );
        } catch (QueryException $exception) {
            $this->assertSame(
                $expected,
                (string) $exception->getCode()
            );
        }
    }
}
