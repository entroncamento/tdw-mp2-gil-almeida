<?php

namespace App\Services\MusicBrainz;

use App\Models\Album;
use App\Models\Artist;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;

class AlbumImporter
{
    public function import(array $payload): Album
    {
        Validator::make($payload, [
            'id' => ['required', 'uuid'],
            'title' => ['required', 'string', 'max:255'],
            'first-release-date' => ['nullable', 'string', 'max:10'],
            'primary-type' => ['nullable', 'string', 'max:50'],
            'secondary-types' => ['nullable', 'array'],
            'secondary-types.*' => ['string'],
            'artist-credit' => ['required', 'array', 'min:1'],
            'artist-credit.*.name' => ['required', 'string', 'max:255'],
            'artist-credit.*.joinphrase' => ['nullable', 'string', 'max:255'],
            'artist-credit.*.artist.id' => ['required', 'uuid'],
            'artist-credit.*.artist.name' => ['required', 'string', 'max:255'],
            'artist-credit.*.artist.sort-name' => ['nullable', 'string', 'max:255'],
        ])->validate();

        return DB::transaction(function () use ($payload) {
            $syncedAt = now();

            $album = Album::updateOrCreate(
                [
                    'musicbrainz_id' => $payload['id'],
                ],
                [
                    'title' => $payload['title'],
                    'first_release_date' => ($payload['first-release-date'] ?? null) ?: null,
                    'primary_type' => $payload['primary-type'] ?? null,
                    'secondary_types' => $payload['secondary-types'] ?? [],
                    'last_synced_at' => $syncedAt,
                ]
            );

            $credits = [];

            foreach (array_values($payload['artist-credit']) as $position => $credit) {
                $artistData = $credit['artist'];

                $artist = Artist::updateOrCreate(
                    [
                        'musicbrainz_id' => $artistData['id'],
                    ],
                    [
                        'name' => $artistData['name'],
                        'sort_name' => $artistData['sort-name'] ?? null,
                        'last_synced_at' => $syncedAt,
                    ]
                );

                $credits[] = [
                    'album_id' => $album->id,
                    'artist_id' => $artist->id,
                    'position' => $position,
                    'credited_name' => $credit['name'],
                    'join_phrase' => $credit['joinphrase'] ?? '',
                ];
            }

            DB::table('album_artists')
                ->where('album_id', $album->id)
                ->delete();

            DB::table('album_artists')->insert($credits);

            app(MetadataSynchronizer::class)->genres($album, $payload);

            return $album->load('artists');
        });
    }
}
