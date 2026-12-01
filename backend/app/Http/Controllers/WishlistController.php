<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\HandlesCatalogueFailures;
use App\Http\Resources\AlbumResource;
use App\Models\Album;
use App\Models\WishlistEntry;
use App\Services\Catalogue\CatalogueService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class WishlistController extends Controller
{
    use HandlesCatalogueFailures;

    public function index(Request $request): JsonResponse
    {
        $input = $request->validate([
            'limit' => ['sometimes', 'required', 'integer', 'min:1', 'max:100'],
            'offset' => ['sometimes', 'required', 'integer', 'min:0', 'max:10000'],
            'source' => ['sometimes', 'in:all,self,friend'],
            'friend' => ['sometimes', 'required', 'string', 'max:255'],
            'sort' => ['sometimes', 'in:newest,oldest,rating'],
        ]);
        $limit = (int) ($input['limit'] ?? 25);
        $offset = (int) ($input['offset'] ?? 0);
        $query = $request->user()->wishlistEntries();
        if (($input['source'] ?? 'all') !== 'all') {
            $input['source'] === 'friend' ? $query->whereNotNull('recommendation_id') : $query->whereNull('recommendation_id');
        }
        if (isset($input['friend'])) {
            $query->whereHas('recommendation.sender', fn ($query) => $query->where('name', $input['friend']));
        }
        $total = (clone $query)->count();
        if (($input['sort'] ?? 'newest') === 'rating') {
            $query->orderByRaw('(SELECT score FROM album_ratings WHERE album_ratings.user_id = wishlist_entries.user_id AND album_ratings.album_id = wishlist_entries.album_id) DESC NULLS LAST');
        }
        $direction = ($input['sort'] ?? 'newest') === 'oldest' ? 'asc' : 'desc';
        $entries = $query->with(['album.artists', 'album.genres', 'recommendation.sender:id,name'])
            ->orderBy('created_at', $direction)->orderBy('id', $direction)
            ->offset($offset)->limit($limit)->get();
        $next = $offset + $entries->count();

        return response()->json([
            'data' => $entries->map(fn (WishlistEntry $entry) => [
                'added_at' => $entry->created_at->toIso8601String(),
                'recommendation_id' => $entry->recommendation_id,
                'recommended_by' => $entry->recommendation?->sender?->name,
                'album' => new AlbumResource($entry->album),
            ])->values(),
            'meta' => [
                'total' => $total,
                'limit' => $limit,
                'offset' => $offset,
                'next_offset' => $entries->isNotEmpty() && $next < $total && $next <= 10000 ? $next : null,
            ],
        ])->header('Cache-Control', 'no-store');
    }

    public function show(Request $request, string $mbid): JsonResponse
    {
        if (! Str::isUuid($mbid)) {
            return $this->error('invalid_mbid', 'Invalid MusicBrainz ID.', 422);
        }

        $mbid = strtolower($mbid);
        $saved = $request->user()->wishlistEntries()
            ->whereHas('album', fn ($query) => $query->where('musicbrainz_id', $mbid))->exists();

        return $this->state($mbid, $saved);
    }

    public function store(Request $request, string $mbid, CatalogueService $catalogue): JsonResponse
    {
        if (! Str::isUuid($mbid)) {
            return $this->error('invalid_mbid', 'Invalid MusicBrainz ID.', 422);
        }

        $mbid = strtolower($mbid);

        return $this->resolve(function () use ($request, $mbid, $catalogue) {
            // A personal library write does not require fresh catalogue metadata.
            // Resolve missing albums before writing the personal row.
            $album = Album::where('musicbrainz_id', $mbid)->first() ?? $catalogue->album($mbid);
            $now = now();

            // PostgreSQL resolves concurrent inserts atomically at the unique constraint.
            // A repeated PUT must not change the original creation timestamp.
            DB::insert(
                'INSERT INTO wishlist_entries (user_id, album_id, created_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (user_id, album_id) DO NOTHING',
                [$request->user()->getKey(), $album->getKey(), $now, $now],
            );

            return $this->state($mbid, true);
        }, true);
    }

    public function destroy(Request $request, string $mbid): Response|JsonResponse
    {
        if (! Str::isUuid($mbid)) {
            return $this->error('invalid_mbid', 'Invalid MusicBrainz ID.', 422);
        }

        $request->user()->wishlistEntries()
            ->whereIn('album_id', Album::query()->where('musicbrainz_id', strtolower($mbid))->select('id'))
            ->delete();

        return response()->noContent()->header('Cache-Control', 'no-store');
    }

    private function state(string $mbid, bool $saved): JsonResponse
    {
        return response()->json(['data' => ['mbid' => $mbid, 'saved' => $saved]])
            ->header('Cache-Control', 'no-store');
    }
}
