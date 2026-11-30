<?php

namespace App\Console\Commands;

use App\Services\MusicBrainz\MusicBrainzClient;
use App\Services\MusicBrainz\ReleaseImporter;
use Illuminate\Console\Command;

class ImportRelease extends Command
{
    protected $signature = 'rotation:import-release {mbid}';

    protected $description = 'Import a MusicBrainz release and its tracklist';

    public function handle(
        MusicBrainzClient $client,
        ReleaseImporter $importer
    ): int {
        $mbid = strtolower($this->argument('mbid'));

        $this->info('Fetching MusicBrainz release...');

        $payload = $client->release($mbid);

        $release = $importer->import($payload);

        $this->info('Release imported successfully.');

        $this->table(
            ['Field', 'Value'],
            [
                ['Internal ID', $release->id],
                ['MusicBrainz ID', $release->musicbrainz_id],
                ['Album', $release->album->title],
                ['Release', $release->title],
                ['Country', $release->country],
                ['Date', $release->release_date],
                ['Barcode', $release->barcode],
                ['Media', $release->media->count()],
                ['Tracks', $release->media->sum(
                    fn ($medium) => $medium->tracks->count()
                )],
            ]
        );

        foreach ($release->media as $medium) {
            $this->newLine();

            $this->info(
                "Medium {$medium->position} — {$medium->format}"
            );

            $this->table(
                ['Number', 'Title', 'Duration (ms)'],
                $medium->tracks->map(fn ($track) => [
                    $track->number,
                    $track->title,
                    $track->duration_ms,
                ])->all()
            );
        }

        return self::SUCCESS;
    }
}
