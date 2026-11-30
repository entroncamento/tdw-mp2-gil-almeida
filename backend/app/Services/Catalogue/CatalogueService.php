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

class CatalogueService
{
    public function __construct(
        private readonly MusicBrainzClient $client,
        private readonly AlbumImporter $albumImporter,
        private readonly ReleaseImporter $releaseImporter,
    ) {}

    public function album(string $mbid): Album
    {
        $mbid = $this->normalizeMbid($mbid);

        return $this->resolve(
            fn () => Album::where('musicbrainz_id', $mbid)->first(),
            fn () => $this->client->releaseGroup($mbid),
            fn (array $payload) => $this->albumImporter->import($payload),
            ['artists'],
            'album',
            $mbid,
        );
    }

    public function release(string $mbid): Release
    {
        $mbid = $this->normalizeMbid($mbid);

        return $this->resolve(
            fn () => Release::where('musicbrainz_id', $mbid)->first(),
            fn () => $this->client->release($mbid),
            fn (array $payload) => $this->releaseImporter->import($payload),
            ['album.artists', 'media.tracks.recording'],
            'release',
            $mbid,
        );
    }

    /**
     * @template T of Album|Release
     *
     * @param  Closure(): (T|null)  $lookup
     * @param  Closure(): array  $fetch
     * @param  Closure(array): T  $import
     * @param  list<string>  $relations
     * @return T
     */
    private function resolve(
        Closure $lookup,
        Closure $fetch,
        Closure $import,
        array $relations,
        string $entity,
        string $mbid,
    ): Album|Release {
        $ttl = max(1, (int) config('catalogue.ttl_seconds', 86400));

        $local = $lookup();

        if ($local?->last_synced_at?->gt(now()->subSeconds($ttl))) {
            return $local->load($relations);
        }

        $lock = Cache::store('database')->lock(
            "catalogue:refresh:$entity:$mbid", 120
        );

        if (! $lock->get()) {
            // Another worker may already have published a newer version.
            $local = $lookup();

            if ($local?->last_synced_at?->gt(now()->subSeconds($ttl))) {
                return $local->load($relations);
            }

            return $this->fallback($local, $relations, $entity, $mbid,
                new MusicBrainzBusyException('Catalogue refresh is in progress.'));
        }

        try {
            // Double-check after acquiring the lock: never use the initial snapshot.
            $local = $lookup();

            if ($local?->last_synced_at?->gt(now()->subSeconds($ttl))) {
                return $local->load($relations);
            }

            try {
                $payload = $fetch();
            } catch (ConnectionException|RequestException $exception) {
                return $this->fallback($local, $relations, $entity, $mbid, $exception);
            }

            // Hold the lock until the import transaction has committed.
            return $import($payload);
        } finally {
            $lock->release();
        }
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
