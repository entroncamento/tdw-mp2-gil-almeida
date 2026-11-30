<?php

namespace Tests\Feature;

use App\Models\Album;
use App\Services\Catalogue\CatalogueService;
use App\Services\MusicBrainz\AlbumImporter;
use App\Services\MusicBrainz\ReleaseImporter;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\RequestException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Validation\ValidationException;
use InvalidArgumentException;
use Tests\TestCase;

class CatalogueServiceTest extends TestCase
{
    use RefreshDatabase;

    private const ALBUM = 'aaaaaaaa-1111-4111-8111-111111111111';

    private const ARTIST = '22222222-2222-4222-8222-222222222222';

    private const RELEASE = '33333333-3333-4333-8333-333333333333';

    private const TRACK = '44444444-4444-4444-8444-444444444444';

    private const RECORDING = '55555555-5555-4555-8555-555555555555';

    private const URL = 'https://musicbrainz.org/ws/2';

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
            'services.musicbrainz.base_url' => self::URL,
            'services.musicbrainz.contact' => 'https://example.com',
            'services.musicbrainz.timeout' => 15,
        ]);

        Http::preventStrayRequests();
    }

    public function test_fresh_album_is_served_without_http(): void
    {
        $album = app(AlbumImporter::class)->import($this->albumPayload());
        Http::fake();

        $result = app(CatalogueService::class)->album(strtoupper(self::ALBUM));

        $this->assertSame($album->id, $result->id);
        $this->assertTrue($result->relationLoaded('artists'));
        $this->assertCount(1, $result->artists);
        Http::assertNothingSent();
    }

    public function test_fresh_release_is_served_without_http(): void
    {
        $release = app(ReleaseImporter::class)->import($this->releasePayload());
        Http::fake();

        $result = app(CatalogueService::class)->release(self::RELEASE);

        $this->assertSame($release->id, $result->id);
        $this->assertTrue($result->relationLoaded('media'));
        $track = $result->media->first()->tracks->first();
        $this->assertTrue($track->relationLoaded('recording'));
        $this->assertSame(238000, $track->recording->duration_ms);
        Http::assertNothingSent();
    }

    public function test_missing_album_is_imported_and_reused(): void
    {
        Http::fake([
            self::URL.'/release-group/*' => Http::response($this->albumPayload(), 200),
        ]);

        $service = app(CatalogueService::class);
        $first = $service->album(self::ALBUM);
        $second = $service->album(self::ALBUM);

        $this->assertSame($first->id, $second->id);
        $this->assertDatabaseCount('albums', 1);
        $this->assertDatabaseCount('artists', 1);
        Http::assertSentCount(1);
    }

    public function test_missing_release_is_imported_and_reused(): void
    {
        Http::fake([
            self::URL.'/release/*' => Http::response($this->releasePayload(), 200),
        ]);

        $service = app(CatalogueService::class);
        $first = $service->release(self::RELEASE);
        $second = $service->release(self::RELEASE);

        $this->assertSame($first->id, $second->id);
        $this->assertDatabaseCount('releases', 1);
        $this->assertDatabaseCount('tracks', 1);
        $this->assertDatabaseCount('recordings', 1);
        Http::assertSentCount(1);
    }

    public function test_expired_album_is_refreshed(): void
    {
        $album = $this->staleAlbum();
        $payload = $this->albumPayload();
        $payload['title'] = 'Updated title';
        Http::fake([
            self::URL.'/release-group/*' => Http::response($payload, 200),
        ]);

        $result = app(CatalogueService::class)->album(self::ALBUM);

        $this->assertSame($album->id, $result->id);
        $this->assertSame('Updated title', $result->title);
        $this->assertTrue($result->last_synced_at->gt($album->last_synced_at));
        $this->assertDatabaseCount('albums', 1);
        Http::assertSentCount(1);
    }

    public function test_expired_release_falls_back_on_503_without_extending_ttl(): void
    {
        $release = app(ReleaseImporter::class)->import($this->releasePayload());
        $release->update(['last_synced_at' => now()->subDays(2)]);
        $release->refresh();
        $previousSync = $release->last_synced_at;
        $previousTrackId = $release->media->first()->tracks->first()->id;
        Http::fake([
            self::URL.'/release/*' => Http::response(['error' => 'busy'], 503),
        ]);

        $result = app(CatalogueService::class)->release(self::RELEASE);

        $this->assertSame($release->id, $result->id);
        $this->assertSame($previousTrackId, $result->media->first()->tracks->first()->id);
        $this->assertTrue($previousSync->equalTo($result->last_synced_at));
        $this->assertTrue($previousSync->equalTo($release->fresh()->last_synced_at));
        Http::assertSentCount(1);
    }

    public function test_expired_album_falls_back_on_connection_failure(): void
    {
        $album = $this->staleAlbum();
        Http::fake([
            self::URL.'/release-group/*' => Http::failedConnection(),
        ]);

        $result = app(CatalogueService::class)->album(self::ALBUM);

        $this->assertSame($album->id, $result->id);
        $this->assertTrue($album->last_synced_at->equalTo($result->last_synced_at));
    }

    public function test_expired_album_falls_back_on_429(): void
    {
        $album = $this->staleAlbum();
        Http::fake([
            self::URL.'/release-group/*' => Http::response('', 429),
        ]);

        $this->assertSame($album->id, app(CatalogueService::class)->album(self::ALBUM)->id);
        Http::assertSentCount(1);
    }

    public function test_missing_album_propagates_503_without_creating_data(): void
    {
        Http::fake([
            self::URL.'/release-group/*' => Http::response('', 503),
        ]);

        try {
            app(CatalogueService::class)->album(self::ALBUM);
            $this->fail('Expected upstream failure.');
        } catch (RequestException $exception) {
            $this->assertSame(503, $exception->response->status());
        }

        $this->assertDatabaseCount('albums', 0);
        Http::assertSentCount(1);
    }

    public function test_permanent_http_error_is_not_hidden_by_fallback(): void
    {
        $this->staleAlbum();
        Http::fake([
            self::URL.'/release-group/*' => Http::response('', 404),
        ]);

        try {
            app(CatalogueService::class)->album(self::ALBUM);
            $this->fail('Expected not-found error.');
        } catch (RequestException $exception) {
            $this->assertSame(404, $exception->response->status());
        }

        $this->assertDatabaseCount('albums', 1);
    }

    public function test_invalid_payload_is_not_hidden_by_fallback(): void
    {
        $album = $this->staleAlbum();
        $payload = $this->albumPayload();
        unset($payload['title']);
        Http::fake([
            self::URL.'/release-group/*' => Http::response($payload, 200),
        ]);

        try {
            app(CatalogueService::class)->album(self::ALBUM);
            $this->fail('Expected validation failure.');
        } catch (ValidationException $exception) {
            $this->assertArrayHasKey('title', $exception->errors());
        }

        $this->assertDatabaseHas('albums', ['id' => $album->id, 'title' => 'Example album']);
    }

    public function test_invalid_mbid_is_rejected_before_http_or_database_lookup(): void
    {
        Http::fake();
        DB::enableQueryLog();
        DB::flushQueryLog();

        try {
            app(CatalogueService::class)->album('invalid-id');
            $this->fail('Expected invalid MBID.');
        } catch (InvalidArgumentException $exception) {
            $this->assertSame('Invalid MusicBrainz ID.', $exception->getMessage());
            $this->assertCount(0, DB::getQueryLog());
        } finally {
            DB::disableQueryLog();
            DB::flushQueryLog();
        }

        Http::assertNothingSent();
    }

    private function staleAlbum(): Album
    {
        $album = app(AlbumImporter::class)->import($this->albumPayload());
        $album->update(['last_synced_at' => now()->subDays(2)]);

        return $album->refresh();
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
