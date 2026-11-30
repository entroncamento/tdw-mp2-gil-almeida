<?php

namespace App\Services\Catalogue;

use App\Models\Album;
use App\Models\Release;
use App\Services\MusicBrainz\AlbumImporter;
use App\Services\MusicBrainz\MusicBrainzClient;
use App\Services\MusicBrainz\ReleaseImporter;
use Closure;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\RequestException;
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
        $local = Album::where('musicbrainz_id', $mbid)->first();

        return $this->resolve(
            $local,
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
        $local = Release::where('musicbrainz_id', $mbid)->first();

        return $this->resolve(
            $local,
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
     * @param  T|null  $local
     * @param  Closure(): array  $fetch
     * @param  Closure(array): T  $import
     * @param  list<string>  $relations
     * @return T
     */
    private function resolve(
        Album|Release|null $local,
        Closure $fetch,
        Closure $import,
        array $relations,
        string $entity,
        string $mbid,
    ): Album|Release {
        $ttl = max(1, (int) config('catalogue.ttl_seconds', 86400));

        if ($local?->last_synced_at?->gt(now()->subSeconds($ttl))) {
            return $local->load($relations);
        }

        try {
            $payload = $fetch();
        } catch (ConnectionException|RequestException $exception) {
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
                'reason' => $status === null ? 'connection_failure' : 'http_error',
                'last_synced_at' => $local->last_synced_at?->toIso8601String(),
            ]);

            return $local->load($relations);
        }

        // Do not swallow validation or database failures. The importer owns its transaction.
        return $import($payload);
    }

    private function normalizeMbid(string $mbid): string
    {
        if (! Str::isUuid($mbid)) {
            throw new InvalidArgumentException('Invalid MusicBrainz ID.');
        }

        return strtolower($mbid);
    }
}
