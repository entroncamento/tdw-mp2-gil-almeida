<?php

namespace App\Services\Archive;

use App\Services\MusicBrainz\MusicBrainzTransport;
use App\Services\MusicBrainz\UpstreamDeadline;
use App\Services\MusicBrainz\UpstreamDeadlineExceeded;
use Closure;
use DateTimeInterface;
use Exception;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\RequestException;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;

class ArchiveUpstream
{
    public readonly UpstreamDeadline $deadline;

    private bool $musicBrainzUnavailable = false;

    private ?string $reason = null;

    private int $retryAfter = 0;

    public function __construct(private readonly MusicBrainzTransport $transport)
    {
        $this->deadline = new UpstreamDeadline(min(30, (float) config('archive.upstream_deadline_seconds')));
    }

    /** A null result means the fetch was skipped or failed. Empty arrays are valid cache entries. */
    public function remember(string $key, DateTimeInterface $expiresAt, Closure $fetch, bool $musicBrainz = true): ?array
    {
        $cached = Cache::get($key);
        if ($cached !== null || ($musicBrainz && $this->musicBrainzUnavailable)) {
            return $cached;
        }

        try {
            $this->deadline->timeout(INF);
            $lock = Cache::lock($key.':refresh', 60);
            if (! $lock->get()) {
                // Another request may have finished between the first read and the lock attempt.
                $cached = Cache::get($key);
                if ($cached === null) {
                    $this->reason ??= 'upstream_unavailable';
                    $this->retryAfter = max($this->retryAfter, 2);
                }

                return $cached;
            }

            try {
                return Cache::remember($key, $expiresAt, $fetch);
            } finally {
                $lock->release();
            }
        } catch (Exception $error) {
            $this->recordFailure($error, $musicBrainz);

            return null;
        }
    }

    private function recordFailure(Exception $error, bool $musicBrainz): void
    {
        $deadlineReached = $error instanceof UpstreamDeadlineExceeded;
        if ($error instanceof ConnectionException) {
            try {
                $this->deadline->timeout(INF);
            } catch (UpstreamDeadlineExceeded) {
                $deadlineReached = true;
            }
        }

        if ($deadlineReached) {
            $this->reason = 'deadline_exceeded';
        } else {
            $this->reason ??= 'upstream_unavailable';
        }
        $this->musicBrainzUnavailable = $this->musicBrainzUnavailable || $musicBrainz;
        $response = $error instanceof RequestException ? $error->response : null;
        $this->retryAfter = max($this->retryAfter, $this->transport->retryAfterHint($response));

        Log::warning('archive.upstream_incomplete', [
            'provider' => $musicBrainz ? 'musicbrainz' : 'groq',
            'reason' => $this->reason,
            'exception' => $error::class,
            'status' => $response?->status(),
        ]);
    }

    public function isIncomplete(): bool
    {
        return $this->reason !== null;
    }

    public function respond(array $data, bool $targetMet = false): JsonResponse
    {
        $partial = ! $targetMet && $this->isIncomplete();
        $unavailable = $partial && $data['albums'] === [];
        $data['status'] = $partial ? 'partial' : 'complete';
        if ($partial) {
            $data['reason'] = $this->reason;
            $data['retry_after'] = $this->retryAfter;
        }

        $body = ['data' => $data];
        if ($unavailable) {
            $body['error'] = ['code' => $this->reason, 'message' => 'Album discovery is temporarily incomplete.'];
        }

        $response = response()->json($body, $unavailable ? 503 : 200)->header('Cache-Control', 'private, no-store');

        return $partial ? $response->header('Retry-After', (string) $this->retryAfter) : $response;
    }
}
