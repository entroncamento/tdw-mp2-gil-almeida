<?php

namespace App\Http\Controllers;

use App\Models\Album;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class LocalCatalogueController extends Controller
{
    public function __invoke(Request $request): JsonResponse
    {
        $input = $request->validate([
            'query' => ['sometimes', 'nullable', 'string', 'max:120'],
            'scope' => ['sometimes', 'required', 'in:main,all'],
            'sort' => ['sometimes', 'required', 'in:recent,release-year,artist'],
            'limit' => ['sometimes', 'required', 'integer', 'min:1', 'max:100'],
            'offset' => ['sometimes', 'required', 'integer', 'min:0', 'max:10000'],
        ]);

        $term = trim($input['query'] ?? '');
        if (! mb_check_encoding($term, 'UTF-8') || str_contains($term, "\0")) {
            throw ValidationException::withMessages(['query' => 'Invalid search term.']);
        }
        $limit = (int) ($input['limit'] ?? 25);
        $offset = (int) ($input['offset'] ?? 0);
        $soundtrack = "EXISTS (SELECT 1 FROM jsonb_array_elements_text(COALESCE(NULLIF(secondary_types, 'null'::jsonb), '[]'::jsonb)) AS secondary(value) WHERE lower(value) = 'soundtrack')";
        $albums = Album::query()->where(function ($query) use ($term, $soundtrack) {
            $query->whereRaw('lower(primary_type) = ?', ['album']);
            if ($term !== '') {
                $query->orWhereRaw($soundtrack);
            }
        });

        // The local index is deliberately partial: a release group's official status
        // may not be known until at least one edition has been imported.
        if (($input['scope'] ?? 'main') === 'main') {
            $albums->whereRaw(($term !== '' ? "($soundtrack OR " : "(")."NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(COALESCE(NULLIF(secondary_types, 'null'::jsonb), '[]'::jsonb)) AS secondary(value) WHERE lower(value) IN (?, ?, ?, ?, ?)))", [
                'live', 'compilation', 'remix', 'demo', 'dj-mix',
            ]);
        }

        if ($term !== '') {
            // Escape the LIKE metacharacters, including the escape character itself.
            $pattern = '%'.strtr($term, ['!' => '!!', '%' => '!%', '_' => '!_']).'%';
            // Keep short and punctuation-only searches literal.
            $fuzzy = mb_strlen($term) >= 4 && preg_match('/^[\p{L}\p{N}\p{M}\s-]+$/u', $term) === 1;

            // Separate candidate queries allow each field to use its own trigram index.
            $titles = DB::table('albums')->selectRaw('id AS album_id');
            $this->matchField($titles, 'albums.title', $term, $pattern, $fuzzy, true);

            $names = DB::table('artists')->join('album_artists', 'artists.id', '=', 'album_artists.artist_id')
                ->select('album_artists.album_id');
            $this->matchField($names, 'artists.name', $term, $pattern, $fuzzy, false);

            $credits = DB::table('album_artists')->select('album_id');
            $this->matchField($credits, 'album_artists.credited_name', $term, $pattern, $fuzzy, false);

            $candidates = $titles->unionAll($names)->unionAll($credits);
            // A multi-word query can span the title and artist credits, in either order.
            // Keep punctuation/wildcards literal and bound the number of token lookups.
            $tokens = $fuzzy ? preg_split('/\s+/u', $term, -1, PREG_SPLIT_NO_EMPTY) : [];
            if (count($tokens) >= 2 && count($tokens) <= 8) {
                $combined = DB::table('albums')->selectRaw('id AS album_id, 4 AS match_rank, 1::real AS match_score');
                foreach (array_unique($tokens) as $token) {
                    $combined->whereIn('albums.id', $this->literalTokenMatches($token));
                }
                $candidates->unionAll($combined);
            }

            $matches = DB::query()->fromSub($candidates, 'matches')
                ->selectRaw('album_id, MIN(match_rank) AS match_rank, MAX(match_score) AS match_score')
                ->groupBy('album_id');

            $albums->joinSub($matches, 'relevance', 'albums.id', '=', 'relevance.album_id');
        }

        $total = (clone $albums)->count();
        $albums->select('albums.*')->with('artists');
        $sort = $input['sort'] ?? 'recent';
        if ($sort === 'release-year') {
            $albums->orderByRaw("substring(albums.first_release_date from '^[0-9]{4}') DESC NULLS LAST");
        } elseif ($sort === 'artist') {
            $albums->orderByRaw("(SELECT NULLIF(lower(trim(string_agg(aa.credited_name || aa.join_phrase, '' ORDER BY aa.position))), '') FROM album_artists aa WHERE aa.album_id = albums.id) ASC NULLS LAST");
        } elseif ($term !== '') {
            $albums->orderBy('relevance.match_rank')->orderByDesc('relevance.match_score');
        }
        $items = $albums->orderByRaw('lower(albums.title)')->orderBy('albums.id')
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

    /** Match a single literal token in any of the indexed catalogue fields. */
    private function literalTokenMatches(string $token): Builder
    {
        $pattern = '%'.strtr($token, ['!' => '!!', '%' => '!%', '_' => '!_']).'%';
        $titles = DB::table('albums')->select('id AS album_id')
            ->whereRaw("lower(albums.title) LIKE lower(?) ESCAPE '!'", [$pattern]);
        $names = DB::table('artists')->join('album_artists', 'artists.id', '=', 'album_artists.artist_id')
            ->select('album_artists.album_id')
            ->whereRaw("lower(artists.name) LIKE lower(?) ESCAPE '!'", [$pattern]);
        $credits = DB::table('album_artists')->select('album_id')
            ->whereRaw("lower(album_artists.credited_name) LIKE lower(?) ESCAPE '!'", [$pattern]);

        return $titles->unionAll($names)->unionAll($credits);
    }

    /** The column identifier is supplied only by the three fixed callers above. */
    private function matchField(Builder $query, string $column, string $term, string $pattern, bool $fuzzy, bool $title): void
    {
        $field = "lower($column)";
        $literal = "$field LIKE lower(?) ESCAPE '!'";
        $exactRank = $title ? 0 : 1;
        $partialRank = $title ? 2 : 3;
        $query->selectRaw("CASE WHEN $field = lower(?) THEN $exactRank WHEN $literal THEN $partialRank ELSE 5 END AS match_rank", [$term, $pattern]);
        if ($fuzzy) {
            $query->selectRaw("GREATEST(similarity($field, lower(?)), word_similarity(lower(?), $field)) AS match_score", [$term, $term]);
        } else {
            $query->selectRaw('0::real AS match_score');
        }
        $query->where(function (Builder $matches) use ($field, $literal, $term, $pattern, $fuzzy) {
            $matches->whereRaw($literal, [$pattern]);
            if ($fuzzy) {
                $matches->orWhereRaw("$field % lower(?)", [$term])
                    ->orWhereRaw("$field %> lower(?)", [$term]);
            }
        });
    }
}
