<?php

namespace App\Jobs;

use App\Services\Archive\ScrobbleRow;
use DateTimeImmutable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\DB;
use RuntimeException;
use Throwable;

final class ProcessLastFmImport implements ShouldQueue
{
    use Queueable;

    public int $timeout = 45;

    public int $tries = 100;

    public int $maxExceptions = 3;

    public array $backoff = [5, 15, 30];

    public function __construct(public int $importId) {}

    public function handle(): void
    {
        $deadline = hrtime(true) + 25_000_000_000;
        $import = $this->active()->first();
        if (! $import) {
            return;
        }

        $file = tmpfile();
        if ($file === false) {
            throw new RuntimeException('Unable to create a temporary CSV stream.');
        }

        try {
            foreach ($this->chunks()->lazyById(1, 'sequence') as $chunk) {
                $bytes = base64_decode($chunk->contents, true);
                if ($bytes === false || fwrite($file, $bytes) !== strlen($bytes)) {
                    throw new RuntimeException('Unable to restore the uploaded CSV.');
                }
            }

            if (ftell($file) !== (int) $import->size) {
                throw new RuntimeException('Unexpected uploaded CSV size.');
            }

            rewind($file);
            if (fread($file, 3) !== "\xEF\xBB\xBF") {
                rewind($file);
            }
            $header = fgetcsv($file, escape: '');
            $keys = array_map(fn ($value) => strtolower(trim($value ?? '')), $header ?: []);
            $columns = array_flip($keys);
            $date = $columns['timestamp'] ?? $columns['uts'] ?? $columns['date'] ?? $columns['played_at'] ?? null;
            if (! isset($columns['artist'], $columns['track']) || $date === null) {
                $this->finish('failed', 'CSV must contain artist, track and timestamp columns.');
                return;
            }

            $position = (int) $import->position;
            $this->active()->update(['status' => 'processing']);
            if ($position > 0 && fseek($file, $position) !== 0) {
                throw new RuntimeException('Unable to resume the uploaded CSV.');
            }

            $latest = now()->addMinutes(5)->timestamp;
            do {
                $rows = [];
                $rejected = 0;
                for ($i = 0; $i < 1000 && ($cells = fgetcsv($file, escape: '')) !== false; $i++) {
                    if ($cells === [null]) {
                        continue;
                    }
                    $record = count($cells) === count($keys) ? ScrobbleRow::make($import->user_id, [
                        'artist' => $cells[$columns['artist']],
                        'track' => $cells[$columns['track']],
                        'album' => isset($columns['album']) ? $cells[$columns['album']] : null,
                        'uts' => $this->timestamp(trim($cells[$date])),
                    ], $latest) : null;

                    if ($record === null) {
                        $rejected++;
                    } else {
                        $rows[] = $record;
                    }
                }

                $next = ftell($file);
                $completed = feof($file) || $next === (int) $import->size;
                $saved = DB::transaction(function () use ($position, $next, $rows, $rejected, $completed) {
                    $current = $this->active()->lockForUpdate()->first();
                    if (! $current || (int) $current->position !== $position) {
                        return false;
                    }

                    $inserted = $rows ? DB::table('lastfm_scrobbles')->insertOrIgnore($rows) : 0;
                    $this->active()->update([
                        'position' => $next,
                        'imported' => $current->imported + $inserted,
                        'skipped' => $current->skipped + count($rows) - $inserted,
                        'rejected' => $current->rejected + $rejected,
                    ]);
                    if ($completed) {
                        $this->finish('completed');
                    }

                    return true;
                });

                if (! $saved || $completed) {
                    return;
                }
                $position = $next;
            } while (hrtime(true) < $deadline);

            $this->release(1);
        } finally {
            fclose($file);
        }
    }

    public function failed(?Throwable $exception): void
    {
        $this->finish('failed', 'Import interrupted. Upload the same CSV to retry. Saved scrobbles will be skipped.');
    }

    private function timestamp(string $value): int
    {
        if (ctype_digit($value)) {
            return (int) $value;
        }

        if (preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/iD', $value) !== 1) {
            return 0;
        }

        try {
            $date = new DateTimeImmutable($value);
            return DateTimeImmutable::getLastErrors() === false ? $date->getTimestamp() : 0;
        } catch (\Exception) {
            return 0;
        }
    }

    private function active()
    {
        return DB::table('lastfm_imports')->where('id', $this->importId)->whereIn('status', ['queued', 'processing']);
    }

    private function chunks()
    {
        return DB::table('lastfm_import_chunks')->where('lastfm_import_id', $this->importId);
    }

    private function finish(string $status, ?string $error = null): void
    {
        DB::transaction(function () use ($status, $error) {
            if ($this->active()->update(['status' => $status, 'error' => $error, 'finished_at' => now()])) {
                $this->chunks()->delete();
            }
        });
    }
}
