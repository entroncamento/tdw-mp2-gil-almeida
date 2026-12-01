<?php

namespace App\Jobs;

use App\Services\MusicBrainz\AlbumImporter;
use App\Services\MusicBrainz\ArtistDiscographyClient;
use App\Services\MusicBrainz\MusicBrainzTransport;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\RequestException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Queue;
use Throwable;

class IngestArtistPage implements ShouldQueue
{
    use Queueable;

    public int $tries = 10;

    public int $timeout = 60;

    public function __construct(
        public int $ingestionId,
        public string $generation,
        public int $offset,
    ) {}

    public function backoff(): array
    {
        return [15, 30, 60, 120, 300];
    }

    public function handle(ArtistDiscographyClient $client, AlbumImporter $importer, MusicBrainzTransport $transport): void
    {
        $lease = Cache::store('database')->lock("catalogue:ingestion:{$this->ingestionId}", 120);
        if (! $lease->get()) {
            $this->release(15);

            return;
        }

        try {
            $run = $this->currentRun();
            if ($run === null) {
                return;
            }

            try {
                $page = $client->page($run->artist_mbid, $this->offset);
            } catch (ConnectionException|RequestException $exception) {
                $response = $exception instanceof RequestException ? $exception->response : null;
                $status = $response?->status();
                if ($status !== null && $status !== 429 && ($status < 500 || $status > 599)) {
                    $this->fail($exception);

                    return;
                }

                $delay = max(15, $transport->retryAfterHint($response));
                Log::info('catalogue.ingestion.deferred', ['id' => $this->ingestionId, 'offset' => $this->offset, 'delay' => $delay]);
                $this->release($delay);

                return;
            }

            DB::transaction(function () use ($page, $importer) {
                // Recheck the cursor under a row lock: an old or repeated job cannot advance it twice.
                $run = $this->currentRun(true);
                if ($run === null) {
                    return;
                }

                $imported = 0;
                $skipped = 0;
                foreach ($page['release-groups'] as $group) {
                    $group['id'] = strtolower($group['id']);
                    // Reserve the unique album key atomically. Never refresh an existing album with browse data.
                    // The reservation and the existing importer share this transaction; a failure rolls both back.
                    $inserted = DB::table('albums')->insertOrIgnore([
                        'musicbrainz_id' => $group['id'],
                        'title' => $group['title'],
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);
                    if ($inserted === 0) {
                        $skipped++;

                        continue;
                    }
                    $importer->import($group);
                    $imported++;
                }

                $next = $this->offset + count($page['release-groups']);
                $total = $page['release-group-count'];
                $complete = $next >= $total;
                DB::table('catalogue_ingestions')->where('id', $run->id)->update([
                    'next_offset' => $next,
                    'total' => $total,
                    'imported' => $run->imported + $imported,
                    'skipped' => $run->skipped + $skipped,
                    'status' => $complete ? 'completed' : 'queued',
                    'last_error' => null,
                    'updated_at' => now(),
                ]);

                if (! $complete) {
                    // Database queue uses the same PostgreSQL connection; enqueue and cursor commit together.
                    Queue::connection('database')->later(3, new self($run->id, $this->generation, $next), '', 'catalogue');
                }
            }, 3);

            Log::info('catalogue.ingestion.page_processed', ['id' => $this->ingestionId, 'offset' => $this->offset]);
        } finally {
            $lease->release();
        }
    }

    private function currentRun(bool $lock = false): ?object
    {
        $query = DB::table('catalogue_ingestions')
            ->where('id', $this->ingestionId)
            ->where('generation', $this->generation)
            ->where('next_offset', $this->offset)
            ->where('status', 'queued');

        return ($lock ? $query->lockForUpdate() : $query)->first();
    }

    public function failed(?Throwable $exception): void
    {
        DB::table('catalogue_ingestions')
            ->where('id', $this->ingestionId)
            ->where('generation', $this->generation)
            ->where('next_offset', $this->offset)
            ->where('status', 'queued')
            ->update([
                'status' => 'failed',
                'last_error' => $exception === null ? 'Queue failure' : class_basename($exception),
                'updated_at' => now(),
            ]);
    }
}
