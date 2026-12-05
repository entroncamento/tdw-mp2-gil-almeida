<?php

namespace App\Services\Catalogue;

use App\Services\MusicBrainz\MusicBrainzClient;
use App\Services\MusicBrainz\MusicBrainzTransport;
use App\Services\MusicBrainz\UpstreamDeadline;
use App\Services\MusicBrainz\UpstreamDeadlineExceeded;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\RequestException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use RuntimeException;

class CommunityAlbums
{
    public const SNAPSHOT = 'catalogue:community-albums:v1';

    public const REFRESH_GATE = self::SNAPSHOT.':queued';

    private const CANDIDATES = self::SNAPSHOT.':candidates';

    private const MAX_CANDIDATES = 40;

    // A delay means the same refresh should resume after the upstream cooldown.
    public function refresh(MusicBrainzClient $musicBrainz): ?int
    {
        $deadline = new UpstreamDeadline(53);
        $payload = Cache::remember(self::CANDIDATES, now()->addDays(3), function () {
            $payload = Http::acceptJson()->withoutRedirecting()->connectTimeout(3)->timeout(6)
                ->get('https://api.listenbrainz.org/1/stats/sitewide/release-groups', [
                    'range' => 'all_time', 'count' => self::MAX_CANDIDATES,
                ])->throw()->json('payload.release_groups');
            if (! is_array($payload)) {
                throw new RuntimeException('ListenBrainz statistics are unavailable.');
            }

            return array_slice($payload, 0, self::MAX_CANDIDATES);
        });

        $rows = [];
        $seen = [];
        $delay = null;
        $transport = app(MusicBrainzTransport::class);
        foreach ($payload as $candidate) {
            $id = $candidate['release_group_mbid'] ?? null;
            if (! is_string($id) || ! Str::isUuid($id)) {
                continue;
            }
            $id = strtolower($id);
            if (isset($seen[$id])) {
                continue;
            }
            $seen[$id] = true;
            $cacheKey = self::SNAPSHOT.':group:'.$id;
            $group = Cache::get($cacheKey);
            if ($group === null && $delay === null) {
                try {
                    $group = $musicBrainz->ratedAlbumCandidate($id, $deadline);
                } catch (RequestException $exception) {
                    if ($exception->response->status() === 404) {
                        $group = [];
                    } elseif ($exception->response->status() === 429 || $exception->response->serverError()) {
                        $delay = $transport->retryAfterHint($exception->response);
                    } else {
                        throw $exception;
                    }
                } catch (ConnectionException|UpstreamDeadlineExceeded) {
                    $delay = $transport->retryAfterHint();
                }
                if ($group !== null) {
                    Cache::put($cacheKey, $group, now()->addDays(3));
                }
            }
            $value = $group['rating']['value'] ?? null;
            $votes = $group['rating']['votes-count'] ?? null;
            if (($group['primary-type'] ?? null) !== 'Album' || ! is_string($group['title'] ?? null)
                || trim($group['title']) === '' || ! is_numeric($value) || $value < 3.5 || $value > 5
                || ! is_int($votes) || $votes < 1
                || ! collect($group['releases'] ?? [])->contains(fn ($release) => ($release['status'] ?? null) === 'Official')) {
                continue;
            }
            $rows[] = [
                'id' => $id,
                'title' => $group['title'],
                'artist-credit' => $group['artist-credit'] ?? [],
                'first-release-date' => $group['first-release-date'] ?? '',
                'primary-type' => 'Album',
                'secondary-types' => $group['secondary-types'] ?? [],
                'rating' => ['value' => (float) $value, 'votes' => $votes],
                'weighted' => ($value * $votes + 35) / ($votes + 10),
                'listens' => max(0, (int) ($candidate['listen_count'] ?? 0)),
            ];
        }

        if ($delay === null) {
            Cache::forget(self::CANDIDATES);
        }
        $previous = Cache::get(self::SNAPSHOT);
        if ($rows === [] || ($delay !== null && $previous && ! ($previous['partial'] ?? false))) {
            return $delay;
        }
        usort($rows, fn ($a, $b) => [$b['weighted'], $b['rating']['votes'], $b['listens']] <=> [$a['weighted'], $a['rating']['votes'], $a['listens']] ?: strcmp($a['id'], $b['id']));
        Cache::put(self::SNAPSHOT, ['updated' => now()->timestamp, 'albums' => $rows, 'partial' => $delay !== null], now()->addDays(30));

        return $delay;
    }

    public function filter(array $rows, string $scope, string $sort): array
    {
        if ($scope === 'main') {
            $rows = array_values(array_filter($rows, fn ($row) => ! array_intersect(
                ['live', 'compilation', 'remix', 'demo', 'dj-mix'],
                array_map('strtolower', $row['secondary-types']),
            )));
        }
        if ($sort === 'release-year') {
            usort($rows, fn ($a, $b) => substr($b['first-release-date'], 0, 4) <=> substr($a['first-release-date'], 0, 4));
        } elseif ($sort === 'artist') {
            $artist = fn ($row) => collect($row['artist-credit'])->map(fn ($credit) => ($credit['name'] ?? '').($credit['joinphrase'] ?? ''))->join('');
            usort($rows, fn ($a, $b) => strcasecmp($artist($a), $artist($b)));
        }

        return $rows;
    }
}
