<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\HandlesCatalogueFailures;
use App\Http\Resources\AlbumResource;
use App\Models\CollectionItem;
use App\Models\Release;
use App\Services\Catalogue\CatalogueService;
use App\Services\Library\IdempotentCreation;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class CollectionController extends Controller
{
    use HandlesCatalogueFailures;

    private const RELATIONS = ['release.album.artists', 'release.album.genres', 'release.media', 'release.labelEntries.label'];

    public function index(Request $request): JsonResponse
    {
        $input = $request->validate([
            'limit' => ['sometimes', 'required', 'integer', 'min:1', 'max:100'],
            'offset' => ['sometimes', 'required', 'integer', 'min:0', 'max:2147483647'],
            'release_mbid' => ['sometimes', 'required', 'uuid'],
            'sort' => ['sometimes', 'in:newest,oldest'],
            'q' => ['sometimes', 'required', 'string', 'max:120', 'not_regex:/\x00/'],
        ]);
        $limit = (int) ($input['limit'] ?? 25);
        $offset = (int) ($input['offset'] ?? 0);
        $query = $request->user()->collectionItems();
        if (isset($input['release_mbid'])) {
            $query->whereHas('release', fn ($query) => $query->where('musicbrainz_id', strtolower($input['release_mbid'])));
        }
        if (isset($input['q'])) {
            $term = '%'.addcslashes($input['q'], '\\%_').'%';
            $query->whereHas('release', fn ($release) => $release->where(function ($release) use ($term) {
                $release->where('title', 'ilike', $term)
                    ->orWhereHas('labelEntries', fn ($label) => $label->where('catalogue_number', 'ilike', $term))
                    ->orWhereHas('album', fn ($album) => $album->where(function ($album) use ($term) {
                        $album->where('title', 'ilike', $term)
                            ->orWhereHas('artists', fn ($artist) => $artist->where('artists.name', 'ilike', $term)
                                ->orWhere('album_artists.credited_name', 'ilike', $term));
                    }));
            }));
        }
        $total = (clone $query)->count();
        $direction = ($input['sort'] ?? 'newest') === 'oldest' ? 'asc' : 'desc';
        $items = $query->with(self::RELATIONS)->orderBy('created_at', $direction)->orderBy('id', $direction)
            ->offset($offset)->limit($limit)->get();
        $next = $offset + $items->count();

        return response()->json([
            'data' => $items->map(fn (CollectionItem $item) => $this->itemData($item))->values(),
            'meta' => [
                'total' => $total,
                'limit' => $limit,
                'offset' => $offset,
                'next_offset' => $items->isNotEmpty() && $next < $total && $next <= 2147483647 ? $next : null,
            ],
        ])->header('Cache-Control', 'no-store');
    }

    public function show(Request $request, string $item): JsonResponse
    {
        $entry = $request->user()->collectionItems()->with(self::RELATIONS)->whereKey($item)->first();

        return $entry ? $this->itemResponse($entry) : $this->missingItem();
    }

    public function store(Request $request, string $mbid, CatalogueService $catalogue, IdempotentCreation $creation): JsonResponse
    {
        if (! Str::isUuid($mbid)) {
            return $this->error('invalid_mbid', 'Invalid MusicBrainz ID.', 422);
        }
        $input = $this->validatedMetadata($request);
        $mbid = strtolower($mbid);
        $items = $request->user()->collectionItems();
        $metadata = ['acquired_on' => $input['acquired_on'] ?? null, 'notes' => $input['notes'] ?? null];

        return $this->resolve(fn () => $creation->run(
            $request, 'copy', [$mbid, $metadata], $items,
            function () use ($items, $mbid, $catalogue, $metadata) {
                // Existing editions need not be refreshed before a personal write.
                $release = Release::where('musicbrainz_id', $mbid)->first() ?? $catalogue->release($mbid);

                return $items->create(['release_id' => $release->getKey()] + $metadata);
            },
            fn (CollectionItem $item) => $this->itemResponse($item->load(self::RELATIONS), 201),
        ), true);
    }

    public function update(Request $request, string $item): JsonResponse
    {
        $input = $this->validatedMetadata($request);

        // Lock only the owned row for a short local update; no upstream HTTP in this transaction.
        return DB::transaction(function () use ($request, $item, $input) {
            $entry = $request->user()->collectionItems()->whereKey($item)->lockForUpdate()->first();
            if (! $entry) {
                return $this->missingItem();
            }
            $entry->fill($input);
            if ($entry->isDirty()) {
                $entry->save();
            }

            return $this->itemResponse($entry->load(self::RELATIONS));
        });
    }

    public function destroy(Request $request, string $item): Response|JsonResponse
    {
        $deleted = $request->user()->collectionItems()->whereKey($item)->delete();

        return $deleted ? response()->noContent()->header('Cache-Control', 'no-store') : $this->missingItem();
    }

    private function validatedMetadata(Request $request): array
    {
        return $request->validate([
            'acquired_on' => ['sometimes', 'nullable', 'date_format:Y-m-d', 'before_or_equal:today'],
            'notes' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'user_id' => ['missing'],
            'release_id' => ['missing'],
        ]);
    }

    private function itemResponse(CollectionItem $item, int $status = 200): JsonResponse
    {
        return response()->json(['data' => $this->itemData($item)], $status)->header('Cache-Control', 'no-store');
    }

    private function missingItem(): JsonResponse
    {
        return $this->error('not_found', 'Collection item not found.', 404)->header('Cache-Control', 'no-store');
    }

    private function itemData(CollectionItem $item): array
    {
        $release = $item->release;

        return [
            'id' => $item->getKey(),
            'acquired_on' => $item->acquired_on?->toDateString(),
            'notes' => $item->notes,
            'created_at' => $item->created_at->toIso8601String(),
            'updated_at' => $item->updated_at->toIso8601String(),
            'release' => [
                'mbid' => $release->musicbrainz_id,
                'title' => $release->title,
                'release_date' => $release->release_date,
                'country' => $release->country,
                'barcode' => $release->barcode,
                'disambiguation' => $release->disambiguation,
                'album' => new AlbumResource($release->album),
                'media' => $release->media->map(fn ($medium) => [
                    'position' => $medium->position,
                    'format' => $medium->format,
                    'track_count' => $medium->track_count,
                ])->values(),
                'labels' => $release->labelEntries->map(fn ($entry) => [
                    'position' => (int) $entry->position,
                    'catalogue_number' => $entry->catalogue_number,
                    'label' => $entry->label === null ? null : [
                        'mbid' => $entry->label->musicbrainz_id,
                        'name' => $entry->label->name,
                    ],
                ])->values(),
            ],
        ];
    }
}
