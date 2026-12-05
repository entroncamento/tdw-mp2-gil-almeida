<?php

namespace App\Http\Controllers;

use App\Jobs\RefreshCommunityAlbums;
use App\Services\Catalogue\CommunityAlbums;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Throwable;

class CommunityAlbumsController extends Controller
{
    public function __invoke(Request $request, CommunityAlbums $catalogue): JsonResponse
    {
        $input = $request->validate([
            'scope' => 'sometimes|in:main,all',
            'sort' => 'sometimes|in:recent,release-year,artist',
            'offset' => 'sometimes|required|integer|min:0|max:10000',
            'limit' => 'sometimes|required|integer|min:1|max:50',
        ]);
        $snapshot = Cache::get(CommunityAlbums::SNAPSHOT);
        if ((! $snapshot || ($snapshot['partial'] ?? false) || $snapshot['updated'] < now()->subDay()->timestamp)
            && config('queue.connections.'.config('queue.default').'.driver') !== 'sync'
            && Cache::add(CommunityAlbums::REFRESH_GATE, true, now()->addMinutes(15))) {
            try {
                RefreshCommunityAlbums::dispatch()->onQueue('catalogue');
            } catch (Throwable $exception) {
                report($exception);
            }
        }

        $rows = $catalogue->filter($snapshot['albums'] ?? [], $input['scope'] ?? 'main', $input['sort'] ?? 'recent');
        $offset = (int) ($input['offset'] ?? 0);
        $limit = (int) ($input['limit'] ?? 10);
        $items = array_map(function ($row) {
            unset($row['weighted'], $row['listens']);

            return $row;
        }, array_slice($rows, $offset, $limit));

        return response()->json(['data' => $items, 'meta' => [
            'available' => $rows !== [], 'partial' => $snapshot['partial'] ?? false,
            'offset' => $offset, 'limit' => $limit, 'total' => count($rows),
        ]]);
    }
}
