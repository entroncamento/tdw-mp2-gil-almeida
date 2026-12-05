<?php

namespace Tests\Feature;

use App\Models\Album;
use App\Models\Release;
use App\Services\MusicBrainz\AlbumImporter;
use App\Services\MusicBrainz\MusicBrainzTransport;
use App\Services\MusicBrainz\ReleaseImporter;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Tests\TestCase;

class CatalogueApiTest extends TestCase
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

    public function test_album_resource_uses_public_identifiers_and_ordered_credits(): void
    {
        app(AlbumImporter::class)->import($this->albumPayload());
        Http::fake();
        $this->getJson(self::API.'/albums/'.self::ALBUM)
            ->assertOk()
            ->assertJsonPath('data.mbid', self::ALBUM)
            ->assertJsonPath('data.title', 'Example album')
            ->assertJsonPath('data.artists.0.mbid', self::ARTIST)
            ->assertJsonPath('data.artists.0.credited_name', 'Example artist')
            ->assertJsonMissingPath('data.id');
        Http::assertNothingSent();
    }

    public function test_release_resource_keeps_track_and_recording_separate(): void
    {
        app(ReleaseImporter::class)->import($this->releasePayload());
        Http::fake();
        $this->getJson(self::API.'/releases/'.self::RELEASE)
            ->assertOk()
            ->assertJsonPath('data.mbid', self::RELEASE)
            ->assertJsonPath('data.album.mbid', self::ALBUM)
            ->assertJsonPath('data.media.0.tracks.0.mbid', self::TRACK)
            ->assertJsonPath('data.media.0.tracks.0.duration_ms', 238133)
            ->assertJsonPath('data.media.0.tracks.0.recording.mbid', self::RECORDING)
            ->assertJsonPath('data.media.0.tracks.0.recording.duration_ms', 238000);
        Http::assertNothingSent();
    }

    public function test_public_artist_metadata_uses_musicbrainz_and_shared_cache(): void
    {
        Http::fake([self::URL.'/artist/*' => Http::response([
            'id' => self::ARTIST,
            'name' => 'Example artist',
            'disambiguation' => 'Experimental duo',
            'genres' => [['name' => 'art rock']],
        ])]);

        for ($i = 0; $i < 2; $i++) {
            $this->getJson(self::API.'/artists/'.self::ARTIST)->assertOk()
                ->assertJsonPath('data.id', self::ARTIST)
                ->assertJsonPath('data.genres.0.name', 'art rock')
                ->assertJsonPath('data.disambiguation', 'Experimental duo');
        }
        Http::assertSentCount(1);
    }

    public function test_first_album_read_returns_ok_and_reuses_persisted_data(): void
    {
        $payload = $this->albumPayload();
        $payload['genres'] = [];
        Http::fake([self::URL.'/release-group/*' => Http::response($payload)]);
        $url = self::API.'/albums/'.self::ALBUM.'?metadata=1';

        $this->assertDatabaseCount('albums', 0);
        $this->getJson($url)->assertOk()->assertJsonPath('data.mbid', self::ALBUM);
        $this->assertDatabaseCount('albums', 1);
        $this->getJson($url)->assertOk()->assertJsonPath('data.mbid', self::ALBUM);
        Http::assertSentCount(1);
    }

    public function test_first_release_read_returns_ok_and_reuses_persisted_data(): void
    {
        $payload = $this->releasePayload();
        $payload['label-info'] = [];
        Http::fake([self::URL.'/release/*' => Http::response($payload)]);
        $url = self::API.'/releases/'.self::RELEASE.'?metadata=1';

        $this->assertDatabaseCount('releases', 0);
        $this->getJson($url)->assertOk()->assertJsonPath('data.mbid', self::RELEASE);
        $this->assertDatabaseCount('releases', 1);
        $this->getJson($url)->assertOk()->assertJsonPath('data.mbid', self::RELEASE);
        Http::assertSentCount(1);
    }

    public function test_public_import_quota_is_shared_across_details_and_preserves_local_reads(): void
    {
        $album = Album::factory()->create();
        $release = Release::factory()->create();
        $stale = Album::factory()->create(['last_synced_at' => now()->subDays(2)]);
        Http::fake([self::URL.'/*' => Http::response([], 404)]);

        $locked = (string) Str::uuid();
        $lock = Cache::store('database')->lock('catalogue:refresh:album:'.$locked, 120);
        $this->assertTrue($lock->get());
        try {
            $this->getJson(self::API.'/albums/'.$locked)->assertServiceUnavailable();
        } finally {
            $lock->release();
        }

        for ($i = 0; $i < 12; $i++) {
            $this->getJson(self::API.'/albums/'.$album->musicbrainz_id)->assertOk();
            $this->getJson(self::API.'/releases/'.$release->musicbrainz_id)->assertOk();
            $this->getJson(self::API.'/albums/'.Str::uuid())->assertNotFound();
        }

        $missingRelease = self::API.'/releases/'.Str::uuid();
        $this->getJson($missingRelease)->assertTooManyRequests()->assertHeader('Retry-After');
        $this->getJson(self::API.'/albums/'.$stale->musicbrainz_id.'?metadata=1')->assertOk();
        $this->getJson(self::API.'/releases/'.$release->musicbrainz_id)->assertOk();
        Http::assertSentCount(12);

        $this->withServerVariables(['REMOTE_ADDR' => '192.0.2.1'])->getJson($missingRelease)->assertNotFound();
        Http::assertSentCount(13);
    }

    public function test_public_detail_limit_is_shared_even_for_local_reads(): void
    {
        $album = Album::factory()->create();
        $release = Release::factory()->create();
        Http::fake();

        for ($i = 0; $i < 120; $i++) {
            $this->getJson(self::API.'/albums/'.$album->musicbrainz_id)->assertOk();
        }

        $this->getJson(self::API.'/releases/'.$release->musicbrainz_id)->assertTooManyRequests()->assertHeader('Retry-After');
        Http::assertNothingSent();
    }

    public function test_search_response_contains_pagination_and_cache_metadata(): void
    {
        Http::fake([self::URL.'/release-group*' => Http::response([
            'count' => 1, 'offset' => 0, 'release-groups' => [$this->albumPayload()],
        ])]);
        $url = self::API.'/search?query=Example&limit=10&offset=0';
        $this->getJson($url)->assertOk()
            ->assertJsonPath('data.0.id', self::ALBUM)
            ->assertJsonPath('meta.total', 1)
            ->assertJsonPath('meta.limit', 10)
            ->assertJsonPath('meta.offset', 0)
            ->assertJsonPath('meta.source', 'upstream')
            ->assertJsonPath('meta.stale', false);
        $this->getJson($url)->assertOk()->assertJsonPath('meta.source', 'cache');
        Http::assertSentCount(1);
    }

    public function test_invalid_parameters_return_422_without_http(): void
    {
        Http::fake();
        $this->getJson(self::API.'/albums/invalid')->assertUnprocessable()
            ->assertJsonPath('error.code', 'invalid_mbid');
        $this->getJson(self::API.'/search?query=Example&limit=101')->assertUnprocessable()
            ->assertJsonPath('error.code', 'invalid_search');
        $this->getJson(self::API.'/search')->assertUnprocessable();
        Http::assertNothingSent();
    }

    public function test_missing_entity_returns_404(): void
    {
        Http::fake([self::URL.'/release-group/*' => Http::response([], 404)]);
        $this->getJson(self::API.'/albums/'.self::ALBUM)->assertNotFound()
            ->assertJsonPath('error.code', 'not_found');
    }

    public function test_upstream_503_returns_safe_json(): void
    {
        Http::fake([self::URL.'/release-group/*' => Http::response(['error' => 'private upstream detail'], 503)]);
        $this->getJson(self::API.'/albums/'.self::ALBUM)->assertStatus(503)
            ->assertHeader('Retry-After', '2')
            ->assertExactJson(['error' => [
                'code' => 'catalogue_unavailable',
                'message' => 'Catalogue temporarily unavailable.',
            ]]);
        $this->assertDatabaseCount('albums', 0);
    }

    public function test_upstream_retry_after_is_forwarded_on_unavailable(): void
    {
        Http::fake([self::URL.'/release-group/*' => Http::response([], 429, ['Retry-After' => '120'])]);
        $response = $this->getJson(self::API.'/albums/'.self::ALBUM)->assertStatus(503)
            ->assertHeader('Retry-After', '120');
        $this->assertStringContainsString('no-store', $response->headers->get('Cache-Control'));
        Http::assertSentCount(1);
    }

    public function test_shared_cooldown_returns_retry_hint_without_http(): void
    {
        config(['musicbrainz_transport.enabled' => true]);
        Cache::store('database')->put(MusicBrainzTransport::NEXT_KEY, microtime(true) + 60, 65);
        Http::fake();

        $response = $this->getJson(self::API.'/albums/'.self::ALBUM)->assertStatus(503);
        $this->assertGreaterThanOrEqual(55, (int) $response->headers->get('Retry-After'));
        Http::assertNothingSent();
    }

    public function test_stale_album_is_served_when_provider_fails(): void
    {
        $album = app(AlbumImporter::class)->import($this->albumPayload());
        $album->update(['last_synced_at' => now()->subDays(2)]);
        $previousSync = $album->fresh()->last_synced_at;
        Http::fake([self::URL.'/release-group/*' => Http::response([], 503)]);
        $this->getJson(self::API.'/albums/'.self::ALBUM)->assertOk()
            ->assertJsonPath('data.last_synced_at', $previousSync->toIso8601String());
        $this->assertTrue($album->fresh()->last_synced_at->equalTo($previousSync));
    }

    public function test_busy_lock_without_local_data_returns_503(): void
    {
        Http::fake();
        $lock = Cache::store('database')->lock('catalogue:refresh:album:'.self::ALBUM, 120);
        $this->assertTrue($lock->get());
        try {
            $this->getJson(self::API.'/albums/'.self::ALBUM)->assertStatus(503)
                ->assertJsonPath('error.code', 'catalogue_unavailable');
            Http::assertNothingSent();
        } finally {
            $lock->release();
        }
    }

    public function test_invalid_import_payload_returns_502(): void
    {
        $payload = $this->albumPayload();
        unset($payload['title']);
        Http::fake([self::URL.'/release-group/*' => Http::response($payload)]);
        $this->getJson(self::API.'/albums/'.self::ALBUM)->assertStatus(502)
            ->assertJsonPath('error.code', 'upstream_error');
        $this->assertDatabaseCount('albums', 0);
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
