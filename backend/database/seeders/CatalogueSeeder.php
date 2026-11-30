<?php

namespace Database\Seeders;

use App\Models\Album;
use App\Models\Artist;
use App\Models\Recording;
use App\Models\Release;
use App\Models\ReleaseMedium;
use App\Models\Track;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use RuntimeException;

class CatalogueSeeder extends Seeder
{
    public function run(): void
    {
        if (! app()->environment('local', 'testing')) {
            throw new RuntimeException(
                'Synthetic catalogue is development-only.'
            );
        }

        DB::transaction(function () {
            if (
                Artist::exists() ||
                Album::exists() ||
                Release::exists() ||
                ReleaseMedium::exists() ||
                Recording::exists() ||
                Track::exists()
            ) {
                throw new RuntimeException(
                    'Catalogue must be empty before seeding.'
                );
            }

            $artists = Artist::factory()
                ->count(5)
                ->create();

            foreach ($artists as $artist) {
                $albums = Album::factory()
                    ->count(4)
                    ->create();

                foreach ($albums as $album) {
                    $album->artists()->attach($artist->id, [
                        'position' => 0,
                        'credited_name' => $artist->name,
                        'join_phrase' => '',
                    ]);

                    $recordings = Recording::factory()
                        ->count(10)
                        ->create();

                    foreach (['CD', 'Vinyl'] as $format) {
                        $release = Release::factory()->create([
                            'album_id' => $album->id,
                            'title' => $album->title,
                            'release_date' => $album->first_release_date,
                            'disambiguation' => $format.' edition',
                        ]);

                        $medium = ReleaseMedium::factory()->create([
                            'release_id' => $release->id,
                            'position' => 1,
                            'format' => $format,
                            'track_count' => 10,
                        ]);

                        foreach ($recordings as $index => $recording) {
                            $position = $index + 1;

                            $number = $format === 'Vinyl'
                                ? ($position <= 5
                                    ? 'A'.$position
                                    : 'B'.($position - 5))
                                : (string) $position;

                            Track::factory()->create([
                                'medium_id' => $medium->id,
                                'recording_id' => $recording->id,
                                'position' => $position,
                                'number' => $number,
                                'title' => $recording->title,
                                'duration_ms' => $recording->duration_ms,
                            ]);
                        }
                    }
                }
            }
        });
    }
}
