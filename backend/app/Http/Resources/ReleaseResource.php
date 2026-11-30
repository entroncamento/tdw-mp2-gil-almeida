<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class ReleaseResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'mbid' => $this->musicbrainz_id,
            'title' => $this->title,
            'release_date' => $this->release_date,
            'country' => $this->country,
            'barcode' => $this->barcode,
            'status' => $this->status,
            'disambiguation' => $this->disambiguation,
            'last_synced_at' => $this->last_synced_at?->toIso8601String(),
            'labels_synced_at' => $this->labels_synced_at?->toIso8601String(),
            'labels' => $this->whenLoaded('labelEntries', fn () => $this->labelEntries->map(fn ($entry) => [
                'position' => (int) $entry->position,
                'catalogue_number' => $entry->catalogue_number,
                'label' => $entry->label === null ? null : [
                    'mbid' => $entry->label->musicbrainz_id,
                    'name' => $entry->label->name,
                ],
            ])->values()->all()),
            'album' => new AlbumResource($this->whenLoaded('album')),
            'media' => $this->whenLoaded('media', fn () => $this->media->map(fn ($medium) => [
                'position' => $medium->position,
                'format' => $medium->format,
                'title' => $medium->title,
                'track_count' => $medium->track_count,
                'tracks' => $medium->tracks->map(fn ($track) => [
                    'mbid' => $track->musicbrainz_id,
                    'position' => $track->position,
                    'number' => $track->number,
                    'title' => $track->title,
                    'duration_ms' => $track->duration_ms,
                    'recording' => [
                        'mbid' => $track->recording->musicbrainz_id,
                        'title' => $track->recording->title,
                        'duration_ms' => $track->recording->duration_ms,
                    ],
                ])->values()->all(),
            ])->values()->all()),
        ];
    }
}
