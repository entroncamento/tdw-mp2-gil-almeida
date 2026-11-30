<?php

namespace App\Services\MusicBrainz;

use App\Models\Recording;
use App\Models\Release;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\ValidationException;

class ReleaseImporter
{
    public function __construct(
        private readonly AlbumImporter $albumImporter
    ) {}

    public function import(array $payload): Release
    {
        $this->validate($payload);

        return DB::transaction(function () use ($payload) {
            $syncedAt = now();

            $album = $this->albumImporter->import(
                $payload['release-group']
            );

            $release = Release::updateOrCreate(
                [
                    'musicbrainz_id' => $payload['id'],
                ],
                [
                    'album_id' => $album->id,
                    'title' => $payload['title'],
                    'release_date' => ($payload['date'] ?? null) ?: null,
                    'country' => ($payload['country'] ?? null) ?: null,
                    'barcode' => ($payload['barcode'] ?? null) ?: null,
                    'status' => ($payload['status'] ?? null) ?: null,
                    'disambiguation' => ($payload['disambiguation'] ?? null) ?: null,
                    'last_synced_at' => $syncedAt,
                ]
            );

            $release->media()->delete();

            foreach ($payload['media'] as $mediumData) {
                $medium = $release->media()->create([
                    'position' => $mediumData['position'],
                    'format' => $mediumData['format'] ?? null,
                    'title' => ($mediumData['title'] ?? null) ?: null,
                    'track_count' => $mediumData['track-count'],
                ]);

                foreach ($mediumData['tracks'] as $trackData) {
                    $recordingData = $trackData['recording'];

                    $recording = Recording::updateOrCreate(
                        [
                            'musicbrainz_id' => $recordingData['id'],
                        ],
                        [
                            'title' => $recordingData['title'],
                            'duration_ms' => $recordingData['length'] ?? null,
                            'last_synced_at' => $syncedAt,
                        ]
                    );

                    $medium->tracks()->create([
                        'recording_id' => $recording->id,
                        'musicbrainz_id' => $trackData['id'],
                        'position' => $trackData['position'],
                        'number' => $trackData['number'],
                        'title' => $trackData['title'],
                        'duration_ms' => $trackData['length'] ?? null,
                    ]);
                }
            }

            app(MetadataSynchronizer::class)->labels($release, $payload);

            return $release->load([
                'album.artists',
                'media.tracks.recording',
            ]);
        });
    }

    private function validate(array $payload): void
    {
        Validator::make($payload, [
            'id' => ['required', 'uuid'],
            'title' => ['required', 'string', 'max:255'],
            'date' => ['nullable', 'string', 'max:10'],
            'country' => ['nullable', 'string', 'size:2'],
            'barcode' => ['nullable', 'string', 'max:255'],
            'status' => ['nullable', 'string', 'max:50'],
            'disambiguation' => ['nullable', 'string'],

            'release-group' => ['required', 'array'],
            'release-group.id' => ['required', 'uuid'],

            'media' => ['required', 'array', 'min:1'],
            'media.*.position' => [
                'required', 'integer', 'min:1', 'distinct',
            ],
            'media.*.format' => ['nullable', 'string', 'max:255'],
            'media.*.title' => ['nullable', 'string', 'max:255'],
            'media.*.track-count' => ['required', 'integer', 'min:1'],

            'media.*.tracks' => ['required', 'array', 'min:1'],
            'media.*.tracks.*.id' => ['required', 'uuid', 'distinct'],
            'media.*.tracks.*.position' => [
                'required', 'integer', 'min:1',
            ],
            'media.*.tracks.*.number' => [
                'required', 'string', 'max:32',
            ],
            'media.*.tracks.*.title' => [
                'required', 'string', 'max:255',
            ],
            'media.*.tracks.*.length' => [
                'nullable', 'integer', 'min:0', 'max:2147483647',
            ],

            'media.*.tracks.*.recording' => ['required', 'array'],
            'media.*.tracks.*.recording.id' => ['required', 'uuid'],
            'media.*.tracks.*.recording.title' => [
                'required', 'string', 'max:255',
            ],
            'media.*.tracks.*.recording.length' => [
                'nullable', 'integer', 'min:0', 'max:2147483647',
            ],
        ])->validate();

        foreach ($payload['media'] as $index => $medium) {
            if (
                ! empty($medium['pregap']) ||
                ! empty($medium['data-tracks'])
            ) {
                throw ValidationException::withMessages([
                    "media.$index" => 'Unsupported special tracks.',
                ]);
            }

            if (count($medium['tracks']) !== (int) $medium['track-count']) {
                throw ValidationException::withMessages([
                    "media.$index.tracks" => 'Incomplete tracklist.',
                ]);
            }

            $positions = array_map(
                fn (array $track) => (int) $track['position'],
                $medium['tracks']
            );

            if (count($positions) !== count(array_unique($positions))) {
                throw ValidationException::withMessages([
                    "media.$index.tracks" => 'Duplicate track positions.',
                ]);
            }
        }
    }
}
