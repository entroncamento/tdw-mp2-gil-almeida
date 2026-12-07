<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\HandlesCatalogueFailures;
use App\Models\Album;
use App\Services\Catalogue\CatalogueSearchService;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

class DiscoveryController extends Controller
{
    use HandlesCatalogueFailures;

    public function search(Request $request): JsonResponse
    {
        $input = $request->validate(['q' => 'required|string|max:120', 'sort' => 'sometimes|in:recent,artist,release-year']);
        $term = trim($input['q']);
        $order = match ($input['sort'] ?? 'recent') {
            'artist' => 'ARTIST_ASC',
            'release-year' => 'RELEASE_DESC',
            default => 'RANKING',
        };
        $key = 'discovery:deezer:v1:'.$order.':'.hash('sha256', mb_strtolower($term));
        try {
            $items = Cache::remember($key, 900, function () use ($term, $order) {
                $reply = Http::acceptJson()->connectTimeout(3)->timeout(7)
                    ->get('https://api.deezer.com/search/album', ['q' => $term, 'limit' => 100, 'order' => $order]);
                $rows = $reply->json('data');
                abort_unless($reply->successful() && is_array($rows) && ! $reply->json('error'), 503);
                $items = [];
                foreach ($rows as $row) {
                    $title = $row['title'] ?? '';
                    $artist = $row['artist']['name'] ?? '';
                    $id = $row['id'] ?? null;
                    if (! is_int($id) || ! is_string($title) || ! is_string($artist) || trim($title) === '' || trim($artist) === '') {
                        continue;
                    }
                    $type = $row['record_type'] ?? '';
                    $identity = json_encode([mb_strtolower($artist), mb_strtolower($title), $type]);
                    $cover = $row['cover_medium'] ?? '';
                    $items[$identity] ??= [
                        'id' => 'dz-'.$id, 'title' => $title, 'artist' => $artist, 'kind' => $type,
                        'year' => null, 'catalogue' => '',
                        'discoveryCover' => is_string($cover) && str_starts_with($cover, 'https://cdn-images.dzcdn.net/') ? $cover : null,
                    ];
                }

                return array_values($items);
            });
        } catch (ConnectionException) {
            return $this->error('discovery_unavailable', 'Album search is temporarily unavailable.', 503);
        }

        return response()->json(['items' => $items]);
    }

    public function match(Request $request, CatalogueSearchService $catalogue): JsonResponse
    {
        $input = $request->validate(['title' => 'required|string|max:300', 'artist' => 'required|string|max:240']);
        $title = trim($input['title']);
        $artist = trim($input['artist']);
        $local = Album::with('artists')->whereRaw('LOWER(title) = LOWER(?)', [$title])->get();
        $matches = [];
        foreach ($local as $album) {
            $credit = $album->artists->map(fn ($a) => ($a->pivot->credited_name ?: $a->name).$a->pivot->join_phrase)->implode('');
            if (self::normalise($artist) === self::normalise($credit)) {
                $matches[] = ['id' => $album->musicbrainz_id, 'title' => $album->title, 'date' => $album->first_release_date];
            }
        }
        if ($matches) {
            return response()->json(['matches' => $matches]);
        }

        $escape = fn ($s) => addcslashes($s, '\\"');
        $expression = 'releasegroup:"'.$escape($title).'" AND artist:"'.$escape($artist).'"';
        if (mb_strlen($expression) > 500) {
            return response()->json(['matches' => []]);
        }

        return $this->resolve(function () use ($catalogue, $expression, $title, $artist) {
            $data = $catalogue->search($expression, 100)['data'];
            $matches = [];
            foreach ($data['release-groups'] as $group) {
                $credit = collect($group['artist-credit'] ?? [])->map(fn ($c) => ($c['name'] ?? $c['artist']['name'] ?? '').($c['joinphrase'] ?? ''))->implode('');
                if (self::normalise($group['title']) === self::normalise($title) && self::normalise($credit) === self::normalise($artist)) {
                    $matches[$group['id']] = ['id' => $group['id'], 'title' => $group['title'], 'date' => $group['first-release-date'] ?? null];
                }
            }

            return response()->json(['matches' => array_values($matches), 'partial' => $data['count'] > 100]);
        });
    }

    private static function normalise(string $value): string
    {
        return Str::squish(preg_replace('/[^\pL\pN]+/u', ' ', mb_strtolower($value)));
    }
}
