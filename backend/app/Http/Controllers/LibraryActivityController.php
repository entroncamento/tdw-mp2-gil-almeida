<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\HandlesCatalogueFailures;
use App\Http\Resources\AlbumResource;
use App\Models\Album;
use App\Models\AlbumRating;
use App\Models\ListeningEvent;
use App\Services\Catalogue\CatalogueService;
use App\Services\Library\IdempotentCreation;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class LibraryActivityController extends Controller
{
    use HandlesCatalogueFailures;

    public function listening(Request $request): JsonResponse
    {
        return $this->page($request, $request->user()->listeningEvents(), 'listened_at', fn (ListeningEvent $event) => $this->eventData($event));
    }

    public function recordListen(Request $request, string $mbid, CatalogueService $catalogue, IdempotentCreation $creation): JsonResponse
    {
        if (! Str::isUuid($mbid)) {
            return $this->error('invalid_mbid', 'Invalid MusicBrainz ID.', 422);
        }

        $input = $request->validate([
            'listened_at' => ['bail', 'sometimes', 'required', 'string', 'date', 'regex:/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/D', 'before_or_equal:now'],
        ]);
        $listenedAt = isset($input['listened_at']) ? Carbon::parse($input['listened_at'])->utc() : null;
        $mbid = strtolower($mbid);
        $events = $request->user()->listeningEvents();

        return $this->resolve(fn () => $creation->run(
            $request, 'listen', [$mbid, $listenedAt?->format('Y-m-d\TH:i:s.u\Z')], $events,
            fn () => $events->create([
                'album_id' => $this->localAlbum($mbid, $catalogue)->getKey(),
                'listened_at' => ($listenedAt ?? now()->utc())->startOfSecond(),
            ]),
            fn (ListeningEvent $event) => response()->json([
                'data' => $this->eventData($event->loadMissing(['album.artists', 'album.genres'])),
            ], 201)->header('Cache-Control', 'no-store'),
        ), true);
    }

    public function deleteListen(Request $request, string $event): Response|JsonResponse
    {
        // Scope the deletion to the authenticated owner, including the existence check.
        $deleted = $request->user()->listeningEvents()->whereKey($event)->delete();

        if (! $deleted) {
            return $this->error('not_found', 'Listening event not found.', 404)->header('Cache-Control', 'no-store');
        }

        return response()->noContent()->header('Cache-Control', 'no-store');
    }

    public function ratings(Request $request): JsonResponse
    {
        return $this->page($request, $request->user()->albumRatings(), 'updated_at', fn (AlbumRating $rating) => [
            'score' => $rating->score,
            'updated_at' => $rating->updated_at->toIso8601String(),
            'album' => new AlbumResource($rating->album),
        ]);
    }

    public function showRating(Request $request, string $mbid): JsonResponse
    {
        if (! Str::isUuid($mbid)) {
            return $this->error('invalid_mbid', 'Invalid MusicBrainz ID.', 422);
        }

        $mbid = strtolower($mbid);
        $rating = $request->user()->albumRatings()
            ->whereHas('album', fn ($query) => $query->where('musicbrainz_id', $mbid))->first();

        return $this->ratingState($mbid, $rating?->score);
    }

    public function storeRating(Request $request, string $mbid, CatalogueService $catalogue): JsonResponse
    {
        if (! Str::isUuid($mbid)) {
            return $this->error('invalid_mbid', 'Invalid MusicBrainz ID.', 422);
        }

        $input = $request->validate(['score' => ['required', 'integer', 'min:1', 'max:10']]);
        $score = (int) $input['score'];
        $mbid = strtolower($mbid);

        return $this->resolve(function () use ($request, $mbid, $catalogue, $score) {
            $album = $this->localAlbum($mbid, $catalogue);
            $now = now();

            // One statement prevents duplicate ratings and preserves timestamps on a repeated PUT.
            DB::statement(
                'INSERT INTO album_ratings (user_id, album_id, score, created_at, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (user_id, album_id) DO UPDATE SET score = EXCLUDED.score, updated_at = EXCLUDED.updated_at WHERE album_ratings.score IS DISTINCT FROM EXCLUDED.score',
                [$request->user()->getKey(), $album->getKey(), $score, $now, $now],
            );

            return $this->ratingState($mbid, $score);
        }, true);
    }

    public function deleteRating(Request $request, string $mbid): Response|JsonResponse
    {
        if (! Str::isUuid($mbid)) {
            return $this->error('invalid_mbid', 'Invalid MusicBrainz ID.', 422);
        }

        $request->user()->albumRatings()
            ->whereIn('album_id', Album::query()->where('musicbrainz_id', strtolower($mbid))->select('id'))
            ->delete();

        return response()->noContent()->header('Cache-Control', 'no-store');
    }

    private function localAlbum(string $mbid, CatalogueService $catalogue): Album
    {
        return Album::where('musicbrainz_id', $mbid)->first() ?? $catalogue->album($mbid);
    }

    private function eventData(ListeningEvent $event): array
    {
        return [
            'id' => $event->getKey(),
            'listened_at' => $event->listened_at->toIso8601String(),
            'recommended_by' => $event->relationLoaded('recommendation') ? $event->recommendation?->sender?->name : null,
            'album' => new AlbumResource($event->album),
        ];
    }

    private function ratingState(string $mbid, ?int $score): JsonResponse
    {
        return response()->json(['data' => ['mbid' => $mbid, 'score' => $score]])->header('Cache-Control', 'no-store');
    }

    private function page(Request $request, HasMany $query, string $order, callable $serialize): JsonResponse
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
        if ($order === 'listened_at' && ($input['source'] ?? 'all') !== 'all') {
            $input['source'] === 'friend' ? $query->whereNotNull('recommendation_id') : $query->whereNull('recommendation_id');
        }
        if ($order === 'listened_at' && isset($input['friend'])) {
            $query->whereHas('recommendation.sender', fn ($query) => $query->where('name', $input['friend']));
        }
        $total = (clone $query)->count();
        if ($order === 'updated_at' && ($input['sort'] ?? 'newest') === 'rating') {
            $query->orderByDesc('score');
        }
        $direction = ($input['sort'] ?? 'newest') === 'oldest' ? 'asc' : 'desc';
        $relations = ['album.artists', 'album.genres'];
        if ($order === 'listened_at') {
            $relations[] = 'recommendation.sender:id,name';
        }
        $entries = $query->with($relations)
            ->orderBy($order, $direction)->orderBy('id', $direction)
            ->offset($offset)->limit($limit)->get();
        $next = $offset + $entries->count();

        return response()->json([
            'data' => $entries->map($serialize)->values(),
            'meta' => [
                'total' => $total,
                'limit' => $limit,
                'offset' => $offset,
                'next_offset' => $entries->isNotEmpty() && $next < $total && $next <= 10000 ? $next : null,
            ],
        ])->header('Cache-Control', 'no-store');
    }
}
