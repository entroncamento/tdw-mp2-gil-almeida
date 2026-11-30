<?php

namespace Tests\Feature;

use App\Services\MusicBrainz\AlbumImporter;
use App\Services\MusicBrainz\ReleaseImporter;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Tests\TestCase;

class CatalogueMetadataImportTest extends TestCase
{
    use RefreshDatabase;

    private const ALBUM = 'aaaaaaaa-1111-4111-8111-111111111111';

    private const ARTIST = '22222222-2222-4222-8222-222222222222';

    private const RELEASE = '33333333-3333-4333-8333-333333333333';

    private const TRACK = '44444444-4444-4444-8444-444444444444';

    private const RECORDING = '55555555-5555-4555-8555-555555555555';

    protected function beforeRefreshingDatabase(): void
    {
        $this->assertTrue(app()->environment('testing'));
        $this->assertSame('pgsql', DB::connection()->getDriverName());
        $this->assertSame('rotation_test', DB::selectOne('SELECT current_database() AS name')->name);
    }

    public function test_genres_are_shared_with_independent_votes(): void
    {
        $payload = $this->albumPayload();
        $payload['genres'] = [['name' => 'Alternative Rock', 'count' => 12]];
        $first = app(AlbumImporter::class)->import($payload);
        $payload['id'] = 'bbbbbbbb-1111-4111-8111-111111111111';
        $payload['genres'][0]['count'] = -2;
        $second = app(AlbumImporter::class)->import($payload);

        $this->assertDatabaseCount('genres', 1);
        $this->assertDatabaseHas('genres', ['name' => 'alternative rock']);
        $this->assertDatabaseHas('album_genres', ['album_id' => $first->id, 'vote_count' => 12]);
        $this->assertDatabaseHas('album_genres', ['album_id' => $second->id, 'vote_count' => -2]);
        $this->assertNotNull($first->fresh()->genres_synced_at);
    }

    public function test_absent_genres_preserve_data_but_empty_genres_clear_associations(): void
    {
        $payload = $this->albumPayload();
        $payload['genres'] = [['name' => 'rock', 'count' => 3]];
        $album = app(AlbumImporter::class)->import($payload);
        $timestamp = (string) $album->fresh()->genres_synced_at;
        $this->travel(2)->hours();
        unset($payload['genres']);
        app(AlbumImporter::class)->import($payload);
        $this->assertDatabaseCount('album_genres', 1);
        $this->assertSame($timestamp, (string) $album->fresh()->genres_synced_at);
        $payload['genres'] = [];
        app(AlbumImporter::class)->import($payload);
        $this->assertDatabaseCount('album_genres', 0);
        $this->assertDatabaseCount('genres', 1);
        $this->assertNotSame($timestamp, (string) $album->fresh()->genres_synced_at);
    }

    public function test_multiple_catalogue_numbers_and_unknown_labels_are_preserved(): void
    {
        $payload = $this->releasePayload();
        $label = ['id' => '77777777-7777-4777-8777-777777777777', 'name' => 'Example label'];
        $payload['label-info'] = [
            ['label' => $label, 'catalog-number' => '001'],
            ['label' => $label, 'catalog-number' => '002'],
            ['label' => null, 'catalog-number' => '003'],
            ['label' => $label, 'catalog-number' => null],
        ];
        $release = app(ReleaseImporter::class)->import($payload);
        app(ReleaseImporter::class)->import($payload);
        $this->assertDatabaseCount('labels', 1);
        $this->assertDatabaseCount('release_labels', 4);
        $this->assertDatabaseHas('release_labels', ['release_id' => $release->id, 'position' => 1, 'catalogue_number' => '002']);
        $this->assertDatabaseHas('release_labels', ['release_id' => $release->id, 'position' => 2, 'label_id' => null, 'catalogue_number' => '003']);
        $this->assertNotNull($release->fresh()->labels_synced_at);
        $this->assertNull($release->album->fresh()->genres_synced_at);
    }

    public function test_absent_labels_preserve_data_but_empty_labels_clear_associations(): void
    {
        $payload = $this->releasePayload();
        $payload['label-info'] = [['label' => null, 'catalog-number' => '001']];
        $release = app(ReleaseImporter::class)->import($payload);
        $timestamp = (string) $release->fresh()->labels_synced_at;
        $this->travel(2)->hours();
        unset($payload['label-info']);
        app(ReleaseImporter::class)->import($payload);
        $this->assertDatabaseCount('release_labels', 1);
        $this->assertSame($timestamp, (string) $release->fresh()->labels_synced_at);
        $payload['label-info'] = [];
        app(ReleaseImporter::class)->import($payload);
        $this->assertDatabaseCount('release_labels', 0);
        $this->assertNotSame($timestamp, (string) $release->fresh()->labels_synced_at);
    }

    public function test_invalid_genres_roll_back_album_changes(): void
    {
        $payload = $this->albumPayload();
        $payload['genres'] = [['name' => 'rock', 'count' => 3]];
        $album = app(AlbumImporter::class)->import($payload);
        $payload['title'] = 'Changed title';
        $payload['genres'] = null;
        try {
            app(AlbumImporter::class)->import($payload);
            $this->fail('Expected validation failure.');
        } catch (ValidationException) {
            $this->assertSame('Example album', $album->fresh()->title);
            $this->assertDatabaseCount('album_genres', 1);
        }
    }

    public function test_invalid_labels_roll_back_release_and_nested_album_changes(): void
    {
        $payload = $this->releasePayload();
        $payload['label-info'] = [['label' => null, 'catalog-number' => '001']];
        $release = app(ReleaseImporter::class)->import($payload);
        $trackId = $release->media->first()->tracks->first()->id;
        $payload['title'] = 'Changed edition';
        $payload['release-group']['title'] = 'Changed album';
        $payload['label-info'] = [['label' => ['name' => 'Missing identifier']]];
        try {
            app(ReleaseImporter::class)->import($payload);
            $this->fail('Expected validation failure.');
        } catch (ValidationException) {
            $this->assertSame('Example album', $release->fresh()->title);
            $this->assertSame('Example album', $release->album->fresh()->title);
            $this->assertDatabaseHas('tracks', ['id' => $trackId]);
            $this->assertDatabaseHas('release_labels', ['release_id' => $release->id, 'catalogue_number' => '001']);
        }
    }

    private function albumPayload(): array
    {
        return [
            'id' => self::ALBUM,
            'title' => 'Example album',
            'first-release-date' => '2007-10-10',
            'primary-type' => 'Album',
            'secondary-types' => [],
            'artist-credit' => [[
                'name' => 'Example artist',
                'joinphrase' => '',
                'artist' => [
                    'id' => self::ARTIST,
                    'name' => 'Example artist',
                    'sort-name' => 'Example artist',
                ],
            ]],
        ];
    }

    private function releasePayload(): array
    {
        return [
            'id' => self::RELEASE,
            'title' => 'Example album',
            'date' => '2007-12-31',
            'country' => 'XE',
            'barcode' => '1234567890123',
            'status' => 'Official',
            'disambiguation' => '',
            'release-group' => $this->albumPayload(),
            'media' => [[
                'position' => 1,
                'format' => 'CD',
                'title' => '',
                'track-count' => 1,
                'tracks' => [[
                    'id' => self::TRACK,
                    'position' => 1,
                    'number' => '1',
                    'title' => 'Example track',
                    'length' => 238133,
                    'recording' => [
                        'id' => self::RECORDING,
                        'title' => 'Example track',
                        'length' => 238000,
                    ],
                ]],
            ]],
        ];
    }
}
