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
        $input = $request->validate(['q' => 'required|string|max:120', 'scope' => 'sometimes|in:main,all', 'sort' => 'sometimes|in:recent,artist,release-year']);
        $term = trim($input['q']);
        $order = match ($input['sort'] ?? 'recent') {
            'artist' => 'ARTIST_ASC',
            'release-year' => 'RELEASE_DESC',
            default => 'RANKING',
        };
        $scope = $input['scope'] ?? 'all';
        $key = 'discovery:deezer:v2:'.$scope.':'.$order.':'.hash('sha256', mb_strtolower($term));
        try {
            $items = Cache::remember($key, 900, function () use ($term, $order, $scope) {
                // Resolve only canonical album links through the fixed Spotify endpoint.
                if (preg_match('~^https://open\.spotify\.com/(?:intl-[a-zA-Z-]+/)?album/([a-zA-Z0-9]{22})/?(?:[?#].*)?$~iD', $term, $link)) {
                    $metadata = Http::acceptJson()->connectTimeout(3)->timeout(5)
                        ->get('https://open.spotify.com/oembed', ['url' => 'https://open.spotify.com/album/'.$link[1]]);
                    abort_if($metadata->status() === 404, 404, 'Spotify album not found.');
                    $name = $metadata->json('title');
                    abort_unless($metadata->successful() && is_string($name) && trim($name) !== '', 503);
                    $term = mb_substr(trim($name), 0, 120);
                }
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
                    if ($scope === 'main' && ! in_array($type, ['album', 'ep'], true)) {
                        continue;
                    }
                    $identity = json_encode([mb_strtolower($artist), mb_strtolower($title), $type]);
                    $cover = $row['cover_medium'] ?? '';
                    $items[$identity] ??= [
                        'id' => 'dz-'.$id, 'title' => $title, 'artist' => $artist, 'kind' => $type,
                        'year' => null, 'catalogue' => '',
                        'discoveryCover' => is_string($cover) && str_starts_with($cover, 'https://cdn-images.dzcdn.net/') ? $cover : null,
                    ];
                }

                return self::rankResults(array_values($items), $term, $order);
            });
        } catch (ConnectionException) {
            return $this->error('discovery_unavailable', 'Album search is temporarily unavailable.', 503);
        }

        return response()->json(['items' => $items]);
    }

    private static function rankResults(array $items, string $query, string $order): array
    {
        $query = self::normalise($query);
        if ($query === '') {
            return $items;
        }
        $wanted = explode(' ', $query);
        $matches = [];
        foreach ($items as $item) {
            $title = self::normalise($item['title']);
            $artist = self::normalise($item['artist']);
            $terms = explode(' ', $artist.' '.$title);
            if (array_diff($wanted, $terms)) {
                continue;
            }

            // Prefer a complete title with an artist fragment over a few scattered words.
            $score = match (true) {
                $query === $artist.' '.$title, $query === $title.' '.$artist => 4,
                $query === $title, $query === $artist => 3,
                $title !== '' && str_contains(' '.$query.' ', ' '.$title.' ') => 2,
                default => 1,
            };
            $matches[] = ['score' => $score, 'item' => $item];
        }

        // Preserve the provider's fuzzy suggestions when no candidate covers the query.
        if (! $matches) {
            return $items;
        }
        if ($order === 'RANKING') {
            usort($matches, fn ($a, $b) => $b['score'] <=> $a['score']);
        }

        return array_column($matches, 'item');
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
        $value = str_replace(["'", "’", "‘", "ʼ"], '', $value);

        return Str::squish(preg_replace('/[^\pL\pN]+/u', ' ', mb_strtolower($value)));
    }
}
