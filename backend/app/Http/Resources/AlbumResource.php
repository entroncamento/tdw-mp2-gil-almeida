<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class AlbumResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'mbid' => $this->musicbrainz_id,
            'title' => $this->title,
            'first_release_date' => $this->first_release_date,
            'primary_type' => $this->primary_type,
            'secondary_types' => $this->secondary_types ?? [],
            'last_synced_at' => $this->last_synced_at?->toIso8601String(),
            'genres_synced_at' => $this->genres_synced_at?->toIso8601String(),
            'genres' => $this->whenLoaded('genres', fn () => $this->genres->map(fn ($genre) => [
                'name' => $genre->name,
                'vote_count' => (int) $genre->pivot->vote_count,
            ])->values()->all()),
            'artists' => $this->whenLoaded('artists', fn () => $this->artists->map(fn ($artist) => [
                'mbid' => $artist->musicbrainz_id,
                'name' => $artist->name,
                'credited_name' => $artist->pivot->credited_name,
                'join_phrase' => $artist->pivot->join_phrase,
                'position' => $artist->pivot->position,
            ])->values()->all()),
        ];
    }
}
