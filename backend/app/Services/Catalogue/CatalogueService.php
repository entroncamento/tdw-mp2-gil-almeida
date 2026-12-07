<?php

namespace App\Services\Catalogue;

use App\Models\Album;
use App\Models\Release;
use App\Services\MusicBrainz\AlbumImporter;
use App\Services\MusicBrainz\MusicBrainzBusyException;
use App\Services\MusicBrainz\MusicBrainzClient;
use App\Services\MusicBrainz\ReleaseImporter;
use Closure;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\RequestException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use InvalidArgumentException;
use Symfony\Component\HttpKernel\Exception\TooManyRequestsHttpException;

class CatalogueService
{
    public function __construct(
        private readonly MusicBrainzClient $client,
        private readonly AlbumImporter $albumImporter,
        private readonly ReleaseImporter $releaseImporter,
    ) {}

    public function album(string $mbid, bool $refreshMetadata = false, ?Closure $reserveImport = null, bool $forceRefresh = false): Album
    {
        $mbid = $this->normalizeMbid($mbid);

        return $this->resolve(
            fn () => Album::where('musicbrainz_id', $mbid)->first(),
            fn () => $this->client->releaseGroup($mbid),
            fn (array $payload) => $this->albumImporter->import($payload),
            ['artists', 'genres'],
            'album',
            $mbid,
            $refreshMetadata ? 'genres_synced_at' : null,
            $reserveImport,
            $forceRefresh,
        );
    }

    public function release(string $mbid, bool $refreshMetadata = false, ?Closure $reserveImport = null, bool $forceRefresh = false): Release
    {
        $mbid = $this->normalizeMbid($mbid);

        return $this->resolve(
            fn () => Release::where('musicbrainz_id', $mbid)->first(),
            fn () => $this->client->release($mbid),
            fn (array $payload) => $this->releaseImporter->import($payload),
            ['album.artists', 'album.genres', 'media.tracks.recording', 'labelEntries.label'],
            'release',
            $mbid,
            $refreshMetadata ? 'labels_synced_at' : null,
            $reserveImport,
            $forceRefresh,
        );
    }

    /**
     * @template T of Album|Release
     *
     * @param  Closure(): (T|null)  $lookup
     * @param  Closure(): array  $fetch
     * @param  Closure(array): T  $import
     * @param  list<string>  $relations
     * @param  (Closure(): ?int)|null  $reserveImport  Returns Retry-After when the public import quota is exhausted.
     * @return T
     */
    private function resolve(
        Closure $lookup,
        Closure $fetch,
        Closure $import,
        array $relations,
        string $entity,
        string $mbid,
        ?string $metadataTimestamp,
        ?Closure $reserveImport,
        bool $forceRefresh,
    ): Album|Release {
        $ttl = max(1, (int) config('catalogue.ttl_seconds', 86400));

        $local = $lookup();

        if (! $forceRefresh && $this->isFresh($local, $ttl, $metadataTimestamp)) {
            return $local->load($relations);
        }

        $lock = Cache::store('database')->lock(
            "catalogue:refresh:$entity:$mbid", 120
        );

        if (! $lock->get()) {
            if ($forceRefresh) {
                throw new MusicBrainzBusyException('Catalogue refresh is in progress.');
            }
            // Another worker may already have published a newer version.
            $local = $lookup();

            if (! $forceRefresh && $this->isFresh($local, $ttl, $metadataTimestamp)) {
                return $local->load($relations);
            }

            return $this->fallback($local, $relations, $entity, $mbid,
                new MusicBrainzBusyException('Catalogue refresh is in progress.'));
        }

        try {
            // Double-check after acquiring the lock: never use the initial snapshot.
            $local = $lookup();

            if (! $forceRefresh && $this->isFresh($local, $ttl, $metadataTimestamp)) {
                return $local->load($relations);
            }

            $retryAfter = $reserveImport?->__invoke();
            if ($retryAfter !== null) {
                return $local?->load($relations)
                    ?? throw new TooManyRequestsHttpException($retryAfter, 'Catalogue import limit reached.');
            }

            try {
                $payload = $fetch();
            } catch (ConnectionException|RequestException $exception) {
                if ($forceRefresh) {
                    throw $exception;
                }
                return $this->fallback($local, $relations, $entity, $mbid, $exception);
            }

            // Hold the lock until the import transaction has committed.
            return $import($payload)->load($relations);
        } finally {
            $lock->release();
        }
    }

    private function isFresh(Album|Release|null $local, int $ttl, ?string $metadataTimestamp): bool
    {
        $cutoff = now()->subSeconds($ttl);

        return $local !== null
            && $local->last_synced_at?->gt($cutoff)
            && ($metadataTimestamp === null || $local->{$metadataTimestamp}?->gt($cutoff));
    }

    private function fallback(
        Album|Release|null $local,
        array $relations,
        string $entity,
        string $mbid,
        ConnectionException|RequestException $exception,
    ): Album|Release {
        $status = $exception instanceof RequestException
            ? $exception->response->status()
            : null;

        $temporary = $status === null || $status === 429
            || ($status >= 500 && $status <= 599);

        if ($local === null || ! $temporary) {
            throw $exception;
        }

        Log::warning('catalogue.stale_fallback', [
            'entity' => $entity,
            'mbid' => $mbid,
            'upstream_status' => $status,
            'reason' => $exception instanceof MusicBrainzBusyException
                ? 'refresh_or_transport_busy'
                : ($status === null ? 'connection_failure' : 'http_error'),
            'last_synced_at' => $local->last_synced_at?->toIso8601String(),
        ]);

        return $local->load($relations);
    }

    private function normalizeMbid(string $mbid): string
    {
        if (! Str::isUuid($mbid)) {
            throw new InvalidArgumentException('Invalid MusicBrainz ID.');
        }

        return strtolower($mbid);
    }
}
