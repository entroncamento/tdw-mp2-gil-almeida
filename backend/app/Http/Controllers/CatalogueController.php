<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\HandlesCatalogueFailures;
use App\Http\Resources\AlbumResource;
use App\Http\Resources\ReleaseResource;
use App\Services\Catalogue\CatalogueSearchService;
use App\Services\Catalogue\CatalogueService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;

class CatalogueController extends Controller
{
    use HandlesCatalogueFailures;

    public function album(string $mbid, Request $request, CatalogueService $catalogue): JsonResponse
    {
        if (! Str::isUuid($mbid)) {
            return $this->error('invalid_mbid', 'Invalid MusicBrainz ID.', 422);
        }

        $validator = Validator::make($request->query(), [
            'metadata' => ['sometimes', 'required', 'in:0,1'],
        ]);

        if ($validator->fails()) {
            return $this->error('invalid_metadata', 'Invalid metadata parameter.', 422);
        }

        $refreshMetadata = (string) ($validator->validated()['metadata'] ?? '0') === '1';

        return $this->resolve(
            fn () => (new AlbumResource($catalogue->album($mbid, $refreshMetadata)))->response()->setStatusCode(200),
            true,
        );
    }

    public function release(string $mbid, Request $request, CatalogueService $catalogue): JsonResponse
    {
        if (! Str::isUuid($mbid)) {
            return $this->error('invalid_mbid', 'Invalid MusicBrainz ID.', 422);
        }

        $validator = Validator::make($request->query(), [
            'metadata' => ['sometimes', 'required', 'in:0,1'],
        ]);

        if ($validator->fails()) {
            return $this->error('invalid_metadata', 'Invalid metadata parameter.', 422);
        }

        $refreshMetadata = (string) ($validator->validated()['metadata'] ?? '0') === '1';

        return $this->resolve(
            fn () => (new ReleaseResource($catalogue->release($mbid, $refreshMetadata)))->response()->setStatusCode(200),
            true,
        );
    }

    public function search(Request $request, CatalogueSearchService $catalogue): JsonResponse
    {
        $validator = Validator::make($request->query(), [
            'query' => ['required', 'string', 'max:500'],
            'limit' => ['sometimes', 'required', 'integer', 'min:1', 'max:100'],
            'offset' => ['sometimes', 'required', 'integer', 'min:0', 'max:10000'],
        ]);

        if ($validator->fails()) {
            return $this->error('invalid_search', 'Invalid catalogue search parameters.', 422);
        }

        $input = $validator->validated();
        $query = trim($input['query']);
        if ($query === '' || ! mb_check_encoding($query, 'UTF-8')) {
            return $this->error('invalid_search', 'Invalid catalogue search parameters.', 422);
        }

        return $this->resolve(function () use ($catalogue, $input, $query) {
            $limit = (int) ($input['limit'] ?? 25);
            $offset = (int) ($input['offset'] ?? 0);
            $result = $catalogue->search($query, $limit, $offset);

            return response()->json([
                'data' => $result['data']['release-groups'],
                'meta' => [
                    'total' => $result['data']['count'],
                    'offset' => $offset,
                    'limit' => $limit,
                    'source' => $result['source'],
                    'stale' => $result['stale'],
                ],
            ]);
        });
    }

    public function releases(string $mbid, Request $request, CatalogueSearchService $catalogue): JsonResponse
    {
        if (! Str::isUuid($mbid)) {
            return $this->error('invalid_mbid', 'Invalid MusicBrainz ID.', 422);
        }

        $validator = Validator::make($request->query(), [
            'limit' => ['sometimes', 'required', 'integer', 'min:1', 'max:100'],
            'offset' => ['sometimes', 'required', 'integer', 'min:0', 'max:10000'],
        ]);

        if ($validator->fails()) {
            return $this->error('invalid_browse', 'Invalid release browse parameters.', 422);
        }

        $input = $validator->validated();

        return $this->resolve(function () use ($catalogue, $input, $mbid) {
            $limit = (int) ($input['limit'] ?? 25);
            $offset = (int) ($input['offset'] ?? 0);
            $result = $catalogue->releases($mbid, $limit, $offset);
            $items = $result['data']['releases'];
            $total = $result['data']['release-count'];
            $next = $offset + count($items);

            return response()->json([
                'data' => $items,
                'meta' => [
                    'total' => $total,
                    'offset' => $offset,
                    'limit' => $limit,
                    'next_offset' => $items !== [] && $next < $total && $next <= 10000 ? $next : null,
                    'source' => $result['source'],
                    'stale' => $result['stale'],
                ],
            ]);
        }, true);
    }
}
