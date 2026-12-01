<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class CatalogueIngestionStatus extends Command
{
    protected $signature = 'rotation:ingestion-status {mbid?}';

    protected $description = 'Show persistent catalogue ingestion progress';

    public function handle(): int
    {
        $query = DB::table('catalogue_ingestions')->orderByDesc('id');
        if ($this->argument('mbid') !== null) {
            $mbid = strtolower($this->argument('mbid'));
            if (! Str::isUuid($mbid)) {
                $this->error('Invalid artist MBID.');

                return self::FAILURE;
            }
            $query->where('artist_mbid', $mbid);
        }

        $this->table(['ID', 'Artist MBID', 'Status', 'Cursor', 'Total', 'Imported', 'Skipped', 'Last error'],
            $query->limit(100)->get()->map(fn ($run) => [
                $run->id, $run->artist_mbid, $run->status, $run->next_offset,
                $run->total ?? '?', $run->imported, $run->skipped, $run->last_error ?? '-',
            ])->all());

        return self::SUCCESS;
    }
}
