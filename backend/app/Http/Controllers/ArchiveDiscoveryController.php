<?php

namespace App\Http\Controllers;

use App\Services\Archive\ArchiveUpstream;
use App\Services\MusicBrainz\MusicBrainzClient;
use App\Services\MusicBrainz\MusicBrainzSearchClient;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;

class ArchiveDiscoveryController extends Controller
{
    public function __invoke(Request $request, MusicBrainzSearchClient $musicBrainz, MusicBrainzClient $client, ArchiveUpstream $upstream): JsonResponse
    {
        $input = $request->validate([
            'kind' => 'required|in:genre,decade',
            'value' => 'required|string|max:255',
        ]);

        $value = mb_strtolower(trim($input['value']));
        $decade = $input['kind'] === 'decade';
        abort_if($value === '' || ($decade && ! preg_match('/^[0-9]{3}0$/D', $value)), 422);

        $cacheKey = 'archive:community-chart:v1:'.hash('sha256', $input['kind'].'|'.$value);
        $cached = Cache::get($cacheKey);
        if ($cached !== null) {
            return $upstream->respond(['source' => 'MusicBrainz', 'albums' => $cached]);
        }

        $end = (int) $value + 9;
        $tag = strtr($value, ['\\' => '\\\\', '"' => '\\"']);
        $filter = $decade ? "firstreleasedate:[{$value}-01-01 TO {$end}-12-31]" : 'tag:"'.$tag.'"';
        $groups = $upstream->remember($cacheKey.':groups', now()->addHours(12),
            fn () => $musicBrainz->releaseGroups('primarytype:album AND '.$filter.' AND releases:[2 TO *]', 12, 0, $upstream->deadline)['release-groups']);

        $albums = collect($groups ?? [])->unique('id')->map(function ($group) use ($upstream, $client, $decade, $value, $end) {
            $date = $group['first-release-date'] ?? '';
            $year = is_string($date) && preg_match('/^\d{4}/', $date) ? (int) substr($date, 0, 4) : null;
            if ($decade && ($year === null || $year < (int) $value || $year > $end)) {
                return null;
            }

            $rating = $upstream->remember('archive:mb-rating:'.$group['id'], now()->addDays(3), function () use ($upstream, $client, $group) {
                $rating = $client->releaseGroup($group['id'], ratingsOnly: true, deadline: $upstream->deadline)['rating'] ?? [];
                if (! is_array($rating)) {
                    throw new \UnexpectedValueException('Invalid MusicBrainz rating.');
                }

                return $rating;
            });
            $votes = (int) ($rating['votes-count'] ?? 0);
            $score = (float) ($rating['value'] ?? 0);
            if ($votes < 3 || $score <= 0 || $score > 5) {
                return null;
            }

            $artist = collect($group['artist-credit'] ?? [])->map(fn ($credit) => ($credit['name'] ?? '').($credit['joinphrase'] ?? ''))->implode('');

            return ['title' => $group['title'], 'artist' => $artist, 'year' => $year,
                'mbid' => $group['id'], 'score' => $score, 'votes' => $votes];
        })->filter()->sortByDesc(fn ($album) => ($album['score'] * $album['votes'] + 17.5) / ($album['votes'] + 5))
            ->values()->all();
        if (! $upstream->isIncomplete()) {
            Cache::put($cacheKey, $albums, now()->addHours(12));
        }

        return $upstream->respond(['source' => 'MusicBrainz', 'albums' => $albums]);
    }
}
