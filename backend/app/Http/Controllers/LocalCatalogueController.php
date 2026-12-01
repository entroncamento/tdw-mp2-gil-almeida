<?php

namespace App\Http\Controllers;

use App\Models\Album;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

class LocalCatalogueController extends Controller
{
    public function __invoke(Request $request): JsonResponse
    {
        $input = $request->validate([
            'query' => ['sometimes', 'nullable', 'string', 'max:120'],
            'scope' => ['sometimes', 'required', 'in:main,all'],
            'limit' => ['sometimes', 'required', 'integer', 'min:1', 'max:100'],
            'offset' => ['sometimes', 'required', 'integer', 'min:0', 'max:10000'],
        ]);

        $term = trim($input['query'] ?? '');
        if (! mb_check_encoding($term, 'UTF-8') || str_contains($term, "\0")) {
            throw ValidationException::withMessages(['query' => 'Invalid search term.']);
        }
        $limit = (int) ($input['limit'] ?? 25);
        $offset = (int) ($input['offset'] ?? 0);
        $albums = Album::query()->whereRaw('lower(primary_type) = ?', ['album']);

        // The local index is deliberately partial: a release group's official status
        // may not be known until at least one edition has been imported.
        if (($input['scope'] ?? 'main') === 'main') {
            $albums->whereRaw("NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(COALESCE(NULLIF(secondary_types, 'null'::jsonb), '[]'::jsonb)) AS secondary(value) WHERE lower(value) IN (?, ?, ?, ?, ?))", [
                'live', 'compilation', 'remix', 'demo', 'dj-mix',
            ]);
        }

        if ($term !== '') {
            // Literal, case-insensitive substring matching, not Lucene or SQL LIKE.
            $albums->where(function (Builder $query) use ($term) {
                $query->whereRaw('strpos(lower(albums.title), lower(?)) > 0', [$term])
                    ->orWhereHas('artists', function (Builder $artists) use ($term) {
                        $artists->where(function (Builder $credit) use ($term) {
                            $credit->whereRaw('strpos(lower(artists.name), lower(?)) > 0', [$term])
                                ->orWhereRaw('strpos(lower(album_artists.credited_name), lower(?)) > 0', [$term]);
                        });
                    });
            });
        }

        $total = (clone $albums)->count();
        $items = $albums->with('artists')
            ->orderByRaw('lower(title)')->orderBy('id')
            ->offset($offset)->limit($limit)->get();

        return response()->json([
            'data' => $items->map(fn (Album $album) => [
                'id' => $album->musicbrainz_id,
                'title' => $album->title,
                'first-release-date' => $album->first_release_date,
                'primary-type' => $album->primary_type,
                'secondary-types' => $album->secondary_types ?? [],
                'artist-credit' => $album->artists->map(fn ($artist) => [
                    'name' => $artist->pivot->credited_name,
                    'joinphrase' => $artist->pivot->join_phrase,
                    'artist' => ['id' => $artist->musicbrainz_id, 'name' => $artist->name],
                ])->values(),
            ])->values(),
            'meta' => [
                'total' => $total,
                'limit' => $limit,
                'offset' => $offset,
                'source' => 'local',
                'partial' => true,
                'stale' => false,
            ],
        ])->header('Cache-Control', 'no-store');
    }
}
