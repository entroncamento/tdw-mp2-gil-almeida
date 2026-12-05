<?php

namespace App\Services\MusicBrainz;

use Closure;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;

class MusicBrainzTransport
{
    public const LOCK_KEY = 'musicbrainz:transport:lock:v1';

    public const NEXT_KEY = 'musicbrainz:transport:next:v1';

    public const FAILURES_KEY = 'musicbrainz:transport:failures:v1';

    /** @param Closure(): Response $request */
    public function send(Closure $request, ?UpstreamDeadline $deadline = null): Response
    {
        $deadline?->timeout(INF);
        if (! config('musicbrainz_transport.enabled')) {
            return $request();
        }

        // Shared across PHP processes using the same PostgreSQL cache store.
        $cache = Cache::store('database');
        // Two 15-second requests and bounded waiting fit comfortably in this lease.
        $lease = $cache->lock(self::LOCK_KEY, 90);

        if (! $lease->get()) {
            Log::info('musicbrainz.transport_busy');

            throw new MusicBrainzBusyException('MusicBrainz request slot is busy.');
        }

        $interval = max(0, (int) config('musicbrainz_transport.interval_ms', 1100));
        $backoff = max($interval, (int) config('musicbrainz_transport.backoff_ms', 2000));
        $budget = max(0, (int) config('musicbrainz_transport.max_wait_ms', 2500));
        $cap = max($backoff, (int) config('musicbrainz_transport.max_backoff_ms', 60000));
        $retention = max(1, (int) config('musicbrainz_transport.failure_retention_seconds', 300));

        try {
            $previous = null;

            for ($attempt = 1; $attempt <= 2; $attempt++) {
                $wait = max(0, (int) ceil(((float) $cache->get(self::NEXT_KEY, 0) - microtime(true)) * 1000));

                if ($wait > $budget) {
                    // Keep the original upstream status and Retry-After on a skipped retry.
                    if ($previous !== null) {
                        return $previous;
                    }

                    Log::info('musicbrainz.cooldown_active', ['remaining_ms' => $wait]);

                    throw new MusicBrainzBusyException('MusicBrainz shared cooldown is active.');
                }

                try {
                    $deadline?->timeout(INF, $wait / 1000);
                    if ($wait > 0) {
                        usleep($wait * 1000);
                        $budget -= $wait;
                    }
                    $deadline?->timeout(INF);
                } catch (UpstreamDeadlineExceeded $exception) {
                    // A retry skipped for time still reports the upstream Retry-After.
                    return $previous ?? throw $exception;
                }

                try {
                    $response = $request();
                } finally {
                    // A connection failure must also respect the minimum interval.
                    $this->schedule($cache, $interval / 1000);
                }

                if (! in_array($response->status(), [429, 503], true)) {
                    if ($response->successful()) {
                        $cache->forget(self::FAILURES_KEY);
                    }

                    return $response;
                }

                // The global transport lease serializes updates to the failure streak.
                $failures = min(16, max(0, (int) $cache->get(self::FAILURES_KEY, 0)) + 1);
                $delay = max(
                    min($cap, $backoff * (2 ** ($failures - 1))) / 1000,
                    $this->retryAfterSeconds($response),
                );
                $cache->put(self::FAILURES_KEY, $failures, max($retention, (int) ceil($delay) + 5));
                $this->schedule($cache, $delay);

                Log::warning('musicbrainz.upstream_throttled', [
                    'status' => $response->status(),
                    'attempt' => $attempt,
                    'consecutive_failures' => $failures,
                    'cooldown_seconds' => $delay,
                ]);

                $previous = $response;
            }

            return $previous;
        } finally {
            $lease->release();
        }
    }

    private function schedule($cache, float $seconds): void
    {
        $cache->put(self::NEXT_KEY, microtime(true) + $seconds, max(1, (int) ceil($seconds) + 5));
    }

    public function retryAfterHint(?Response $response = null): int
    {
        $remaining = config('musicbrainz_transport.enabled')
            ? max(0, (float) Cache::store('database')->get(self::NEXT_KEY, 0) - microtime(true))
            : 0;
        $upstream = $response === null ? 0 : $this->retryAfterSeconds($response);

        return (int) ceil(max(2, $remaining, $upstream));
    }

    private function retryAfterSeconds(Response $response): float
    {
        $header = trim((string) $response->header('Retry-After'));

        if ($header === '') {
            return 0;
        }

        if (ctype_digit($header)) {
            // Avoid integer overflow from invalid/unreasonably large header values.
            return min((float) $header, 31536000);
        }

        $date = strtotime($header);

        return $date === false ? 0 : min(31536000, max(0, $date - microtime(true)));
    }
}
