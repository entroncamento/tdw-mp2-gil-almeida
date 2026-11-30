<?php

namespace Tests\Feature;

use App\Services\MusicBrainz\AlbumImporter;
use App\Services\MusicBrainz\ReleaseImporter;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class CatalogueMetadataApiTest extends TestCase
{
    use RefreshDatabase;

    private const ALBUM = 'aaaaaaaa-1111-4111-8111-111111111111';

    private const ARTIST = '22222222-2222-4222-8222-222222222222';

    private const RELEASE = '33333333-3333-4333-8333-333333333333';

    private const TRACK = '44444444-4444-4444-8444-444444444444';

    private const RECORDING = '55555555-5555-4555-8555-555555555555';

    private const URL = 'https://musicbrainz.org/ws/2';

    private const API = '/api/v1/catalogue';

    protected function beforeRefreshingDatabase(): void
    {
        $this->assertTrue(app()->environment('testing'));
        $this->assertSame('pgsql', DB::connection()->getDriverName());
        $this->assertSame('rotation_test', DB::selectOne('SELECT current_database() AS name')->name);
    }

    protected function setUp(): void
    {
        parent::setUp();
        config([
            'catalogue.ttl_seconds' => 86400,
            'catalogue_search.ttl_seconds' => 900,
            'catalogue_search.retention_seconds' => 604800,
            'musicbrainz_transport.enabled' => false,
            'services.musicbrainz.base_url' => self::URL,
            'services.musicbrainz.contact' => 'https://example.com',
            'services.musicbrainz.timeout' => 15,
        ]);
        Http::preventStrayRequests();
    }

    public function test_album_serializes_genres_ordered_by_votes(): void
    {
        $payload = $this->albumPayload();
        $payload['genres'] = [
            ['name' => 'Rock', 'count' => 2],
            ['name' => 'Alternative Rock', 'count' => 8],
        ];
        app(AlbumImporter::class)->import($payload);
        Http::fake();

        $this->getJson(self::API.'/albums/'.self::ALBUM.'?metadata=1')
            ->assertOk()
            ->assertJsonPath('data.genres.0.name', 'alternative rock')
            ->assertJsonPath('data.genres.0.vote_count', 8)
            ->assertJsonPath('data.genres.1.name', 'rock')
            ->assertJsonMissingPath('data.genres.0.id');
        Http::assertNothingSent();
    }

    public function test_release_serializes_all_label_entries_including_unknown_labels(): void
    {
        $payload = $this->releasePayload();
        $label = ['id' => '77777777-7777-4777-8777-777777777777', 'name' => 'Example label'];
        $payload['label-info'] = [
            ['label' => $label, 'catalog-number' => '001'],
            ['label' => $label, 'catalog-number' => '002'],
            ['label' => null, 'catalog-number' => '003'],
        ];
        $payload['release-group']['genres'] = [['name' => 'Rock', 'count' => 4]];
        app(ReleaseImporter::class)->import($payload);
        Http::fake();
        $this->getJson(self::API.'/releases/'.self::RELEASE.'?metadata=1')
            ->assertOk()
            ->assertJsonCount(3, 'data.labels')
            ->assertJsonPath('data.labels.0.label.mbid', $label['id'])
            ->assertJsonPath('data.labels.1.catalogue_number', '002')
            ->assertJsonPath('data.labels.2.label', null)
            ->assertJsonPath('data.labels.2.catalogue_number', '003')
            ->assertJsonPath('data.album.genres.0.name', 'rock')
            ->assertJsonMissingPath('data.labels.0.label.id');
        Http::assertNothingSent();
    }

    public function test_unknown_genres_refresh_on_opt_in_but_not_default_read(): void
    {
        app(AlbumImporter::class)->import($this->albumPayload());
        $payload = $this->albumPayload();
        $payload['genres'] = [];
        Http::fake([self::URL.'/release-group/*' => Http::response($payload)]);
        $url = self::API.'/albums/'.self::ALBUM;
        $this->getJson($url)->assertOk()->assertJsonPath('data.genres_synced_at', null);
        Http::assertNothingSent();
        $response = $this->getJson($url.'?metadata=1')->assertOk()->assertJsonPath('data.genres', []);
        $this->assertNotNull($response->json('data.genres_synced_at'));
        $this->getJson($url.'?metadata=1')->assertOk();
        Http::assertSentCount(1);
    }

    public function test_expired_genres_refresh_even_when_core_is_fresh(): void
    {
        $payload = $this->albumPayload();
        $payload['genres'] = [['name' => 'Rock', 'count' => 2]];
        $album = app(AlbumImporter::class)->import($payload);
        $album->forceFill(['genres_synced_at' => now()->subDays(2)])->save();
        $payload['genres'] = [['name' => 'Electronic', 'count' => 5]];
        Http::fake([self::URL.'/release-group/*' => Http::response($payload)]);
        $this->getJson(self::API.'/albums/'.self::ALBUM.'?metadata=1')
            ->assertOk()->assertJsonPath('data.genres.0.name', 'electronic');
        Http::assertSentCount(1);
    }

    public function test_unknown_labels_refresh_on_opt_in(): void
    {
        app(ReleaseImporter::class)->import($this->releasePayload());
        $payload = $this->releasePayload();
        $payload['label-info'] = [['label' => null, 'catalog-number' => '007']];
        Http::fake([self::URL.'/release/*' => Http::response($payload)]);
        $url = self::API.'/releases/'.self::RELEASE.'?metadata=1';
        $response = $this->getJson($url)->assertOk()->assertJsonPath('data.labels.0.catalogue_number', '007');
        $this->assertNotNull($response->json('data.labels_synced_at'));
        $this->getJson($url)->assertOk();
        Http::assertSentCount(1);
    }

    public function test_metadata_refresh_failure_preserves_previous_timestamp_and_data(): void
    {
        $payload = $this->albumPayload();
        $payload['genres'] = [['name' => 'Rock', 'count' => 2]];
        $album = app(AlbumImporter::class)->import($payload);
        $album->forceFill(['genres_synced_at' => now()->subDays(2)])->save();
        $previous = $album->fresh()->genres_synced_at->toIso8601String();
        Http::fake([self::URL.'/release-group/*' => Http::response([], 503)]);
        $this->getJson(self::API.'/albums/'.self::ALBUM.'?metadata=1')
            ->assertOk()
            ->assertJsonPath('data.genres.0.name', 'rock')
            ->assertJsonPath('data.genres_synced_at', $previous);
        $this->assertSame($previous, $album->fresh()->genres_synced_at->toIso8601String());
        Http::assertSentCount(1);
    }

    public function test_invalid_metadata_flag_is_rejected_without_http(): void
    {
        Http::fake();
        $this->getJson(self::API.'/albums/'.self::ALBUM.'?metadata=invalid')->assertUnprocessable()
            ->assertJsonPath('error.code', 'invalid_metadata');
        $this->getJson(self::API.'/releases/'.self::RELEASE.'?metadata=2')->assertUnprocessable();
        Http::assertNothingSent();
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
