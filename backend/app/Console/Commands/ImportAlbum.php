<?php

namespace App\Console\Commands;

use App\Services\MusicBrainz\AlbumImporter;
use App\Services\MusicBrainz\MusicBrainzClient;
use Illuminate\Console\Command;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\RequestException;

class ImportAlbum extends Command
{
    protected $signature = 'rotation:import-album {mbid}';

    protected $description = 'Import a MusicBrainz release group';

    public function handle(
        MusicBrainzClient $client,
        AlbumImporter $importer
    ): int {
        $mbid = strtolower($this->argument('mbid'));

        $this->info('Fetching MusicBrainz release group...');

        try {
            $payload = $client->releaseGroup($mbid);
        } catch (RequestException $exception) {
            $status = $exception->response->status();

            $this->error("MusicBrainz returned HTTP {$status}.");

            if (in_array($status, [429, 503], true)) {
                $this->warn('MusicBrainz temporarily unavailable.');
            }

            return self::FAILURE;
        } catch (ConnectionException $exception) {
            $this->error('Could not connect to MusicBrainz.');

            return self::FAILURE;
        }

        $album = $importer->import($payload);

        $this->info('Album imported successfully.');

        $this->table(
            ['Field', 'Value'],
            [
                ['Internal ID', $album->id],
                ['MusicBrainz ID', $album->musicbrainz_id],
                ['Title', $album->title],
                ['Release date', $album->first_release_date],
                ['Artists', $album->artists->pluck('name')->join(', ')],
            ]
        );

        return self::SUCCESS;
    }
}
