<?php

namespace App\Console\Commands;

use App\Jobs\IngestArtistPage;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;

class IngestArtist extends Command
{
    protected $signature = 'rotation:ingest-artist {mbid} {--resume : Requeue the saved cursor} {--restart : Scan again from the first page}';

    protected $description = 'Queue album and EP discovery for a MusicBrainz artist';

    public function handle(): int
    {
        $mbid = strtolower($this->argument('mbid'));
        if (! Str::isUuid($mbid) || ($this->option('resume') && $this->option('restart'))) {
            $this->error('Provide a valid artist MBID and at most one recovery option.');

            return self::FAILURE;
        }

        // The atomic enqueue invariant requires the jobs table and catalogue to use the same connection.
        $queueConnection = config('queue.connections.database.connection') ?: config('database.default');
        if ($queueConnection !== config('database.default') || config('queue.connections.database.after_commit')) {
            $this->error('Catalogue ingestion requires the same database connection and after_commit=false.');

            return self::FAILURE;
        }

        $generation = (string) Str::uuid();
        $id = DB::transaction(function () use ($mbid, $generation) {
            $created = DB::table('catalogue_ingestions')->insertOrIgnore([
                'artist_mbid' => $mbid,
                'generation' => $generation,
                'status' => 'queued',
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            $run = DB::table('catalogue_ingestions')->where('artist_mbid', $mbid)->lockForUpdate()->first();
            if (! $created && ! $this->option('resume') && ! $this->option('restart')) {
                return null;
            }
            if ($this->option('resume') && $run->status === 'completed') {
                return null;
            }

            $restart = $this->option('restart');
            $offset = $restart ? 0 : $run->next_offset;
            DB::table('catalogue_ingestions')->where('id', $run->id)->update([
                'generation' => $generation,
                'status' => 'queued',
                'next_offset' => $offset,
                'total' => $restart ? null : $run->total,
                'imported' => $restart ? 0 : $run->imported,
                'skipped' => $restart ? 0 : $run->skipped,
                'last_error' => null,
                'updated_at' => now(),
            ]);
            Queue::connection('database')->push(new IngestArtistPage($run->id, $generation, $offset), '', 'catalogue');

            return $run->id;
        });

        if ($id === null) {
            $this->warn('An ingestion already exists. Inspect status; use --resume or --restart explicitly.');

            return self::FAILURE;
        }

        $this->info("Ingestion {$id} queued. Run the catalogue queue worker.");

        return self::SUCCESS;
    }
}
