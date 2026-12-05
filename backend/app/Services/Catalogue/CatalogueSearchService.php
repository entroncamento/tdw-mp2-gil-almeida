<?php

namespace App\Services\Catalogue;

use App\Services\MusicBrainz\MusicBrainzBusyException;
use App\Services\MusicBrainz\MusicBrainzSearchClient;
use Closure;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\RequestException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use InvalidArgumentException;

class CatalogueSearchService
{
    public function __construct(
        private readonly MusicBrainzSearchClient $client,
    ) {}

    public function artist(string $mbid): array
    {
        $mbid = strtolower($mbid);

        return $this->cachedPage('catalogue:artist:v1:'.$mbid, fn () => $this->client->artist($mbid));
    }

    /**
     * Search MusicBrainz release groups using its Lucene query syntax.
     *
     * @return array{data: array, source: string, stale: bool}
     */
    public function search(string $query, int $limit = 25, int $offset = 0): array
    {
        $query = trim($query);

        if ($query === '' || ! mb_check_encoding($query, 'UTF-8') || mb_strlen($query) > 500
            || $limit < 1 || $limit > 100 || $offset < 0 || $offset > 10000) {
            throw new InvalidArgumentException('Invalid catalogue search parameters.');
        }

        // The key includes every parameter affecting the upstream response.
        $key = 'catalogue:search:release-group:v1:'.hash('sha256', json_encode([
            $query, $limit, $offset,
        ], JSON_THROW_ON_ERROR));

        return $this->cachedPage($key, fn () => $this->client->releaseGroups($query, $limit, $offset));
    }

    /** @return array{data: array, source: string, stale: bool} */
    public function releases(string $mbid, int $limit = 25, int $offset = 0): array
    {
        if (! Str::isUuid($mbid) || $limit < 1 || $limit > 100 || $offset < 0 || $offset > 10000) {
            throw new InvalidArgumentException('Invalid release browse parameters.');
        }

        $mbid = strtolower($mbid);
        $key = 'catalogue:browse:release:v1:'.hash('sha256', json_encode([
            $mbid, $limit, $offset,
        ], JSON_THROW_ON_ERROR));

        return $this->cachedPage($key, fn () => $this->client->releases($mbid, $limit, $offset));
    }

    private function cachedPage(string $key, Closure $fetch): array
    {
        $ttl = max(1, (int) config('catalogue_search.ttl_seconds'));
        $retention = max($ttl, (int) config('catalogue_search.retention_seconds'));

        // Explicit database store: PHPUnit normally uses the array cache.
        $cache = Cache::store('database');
        $entry = $cache->get($key);

        if ($entry !== null && now()->timestamp < $entry['fetched_at'] + $ttl) {
            return ['data' => $entry['data'], 'source' => 'cache', 'stale' => false];
        }

        $lock = $cache->lock('catalogue:refresh:'.$key, 120);

        if (! $lock->get()) {
            $entry = $cache->get($key);

            if ($entry !== null && now()->timestamp < $entry['fetched_at'] + $ttl) {
                return ['data' => $entry['data'], 'source' => 'cache', 'stale' => false];
            }

            return $this->fallback($entry, $key, $retention,
                new MusicBrainzBusyException('Catalogue search refresh is in progress.'));
        }

        try {
            // Another worker may have refreshed the cache before we acquired the lock.
            $entry = $cache->get($key);

            if ($entry !== null && now()->timestamp < $entry['fetched_at'] + $ttl) {
                return ['data' => $entry['data'], 'source' => 'cache', 'stale' => false];
            }

            try {
                $payload = $fetch();
            } catch (ConnectionException|RequestException $exception) {
                return $this->fallback($entry, $key, $retention, $exception);
            }

            $cache->put($key, [
                'data' => $payload,
                'fetched_at' => now()->timestamp,
            ], $retention);

            return ['data' => $payload, 'source' => 'upstream', 'stale' => false];
        } finally {
            $lock->release();
        }
    }

    private function fallback(
        ?array $entry,
        string $key,
        int $retention,
        ConnectionException|RequestException $exception,
    ): array {
        $status = $exception instanceof RequestException
            ? $exception->response->status()
            : null;

        $temporary = $status === null || $status === 429
            || ($status >= 500 && $status <= 599);

        if ($entry === null || ! $temporary
            || now()->timestamp >= $entry['fetched_at'] + $retention) {
            throw $exception;
        }

        Log::warning('catalogue.search.stale_fallback', [
            'cache_key' => $key,
            'upstream_status' => $status,
            'age_seconds' => now()->timestamp - $entry['fetched_at'],
        ]);

        return ['data' => $entry['data'], 'source' => 'cache', 'stale' => true];
    }
}
