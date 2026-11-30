<?php

namespace App\Services\MusicBrainz;

use App\Models\Album;
use App\Models\Release;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\ValidationException;

class MetadataSynchronizer
{
    public function genres(Album $album, array $payload): void
    {
        if (! array_key_exists('genres', $payload)) {
            return;
        }

        Validator::make($payload, [
            'genres' => ['present', 'array', 'list'],
            'genres.*' => ['required', 'array'],
            'genres.*.name' => ['required', 'string', 'max:255'],
            'genres.*.count' => ['required', 'integer', 'min:-2147483648', 'max:2147483647'],
        ])->validate();

        $genres = [];
        foreach ($payload['genres'] as $genre) {
            $name = mb_strtolower(trim($genre['name']), 'UTF-8');
            if ($name === '' || array_key_exists($name, $genres)) {
                throw ValidationException::withMessages(['genres' => 'Empty or duplicate genre name.']);
            }
            $genres[$name] = (int) $genre['count'];
        }
        ksort($genres, SORT_STRING);

        DB::transaction(function () use ($album, $genres) {
            Album::whereKey($album->id)->lockForUpdate()->firstOrFail();
            $now = now();
            $rows = [];

            foreach ($genres as $name => $count) {
                DB::table('genres')->insertOrIgnore([
                    'name' => (string) $name,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
                $rows[] = [
                    'album_id' => $album->id,
                    'genre_id' => DB::table('genres')->where('name', (string) $name)->value('id'),
                    'vote_count' => $count,
                ];
            }

            DB::table('album_genres')->where('album_id', $album->id)->delete();
            if ($rows !== []) {
                DB::table('album_genres')->insert($rows);
            }
            $album->forceFill(['genres_synced_at' => $now])->save();
        });
    }

    public function labels(Release $release, array $payload): void
    {
        if (! array_key_exists('label-info', $payload)) {
            return;
        }

        Validator::make($payload, [
            'label-info' => ['present', 'array', 'list'],
            'label-info.*' => ['array'],
            'label-info.*.catalog-number' => ['nullable', 'string', 'max:255'],
            'label-info.*.label' => ['nullable', 'array'],
        ])->validate();

        $labels = [];
        foreach ($payload['label-info'] as $entry) {
            if (($entry['label'] ?? null) === null) {
                continue;
            }
            Validator::make($entry['label'], [
                'id' => ['required', 'uuid'],
                'name' => ['required', 'string', 'max:255'],
            ])->validate();
            $mbid = strtolower($entry['label']['id']);
            $name = $entry['label']['name'];
            if (isset($labels[$mbid]) && $labels[$mbid] !== $name) {
                throw ValidationException::withMessages(['label-info' => 'Conflicting names for the same label.']);
            }
            $labels[$mbid] = $name;
        }
        ksort($labels, SORT_STRING);

        DB::transaction(function () use ($release, $payload, $labels) {
            Release::whereKey($release->id)->lockForUpdate()->firstOrFail();
            $now = now();
            $ids = [];
            foreach ($labels as $mbid => $name) {
                DB::table('labels')->upsert([[
                    'musicbrainz_id' => $mbid,
                    'name' => $name,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]], ['musicbrainz_id'], ['name', 'updated_at']);
                $ids[$mbid] = DB::table('labels')->where('musicbrainz_id', $mbid)->value('id');
            }

            $rows = [];
            foreach ($payload['label-info'] as $position => $entry) {
                $label = $entry['label'] ?? null;
                $number = $entry['catalog-number'] ?? null;
                $rows[] = [
                    'release_id' => $release->id,
                    'label_id' => $label === null ? null : $ids[strtolower($label['id'])],
                    'position' => $position,
                    'catalogue_number' => $number === '' ? null : $number,
                ];
            }

            DB::table('release_labels')->where('release_id', $release->id)->delete();
            if ($rows !== []) {
                DB::table('release_labels')->insert($rows);
            }
            $release->forceFill(['labels_synced_at' => $now])->save();
        });
    }
}
