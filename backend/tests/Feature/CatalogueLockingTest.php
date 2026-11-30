<?php

namespace Tests\Feature;

use App\Models\Album;
use App\Models\Release;
use App\Services\Catalogue\CatalogueSearchService;
use App\Services\Catalogue\CatalogueService;
use App\Services\MusicBrainz\MusicBrainzBusyException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Validation\ValidationException;
use Tests\TestCase;

class CatalogueLockingTest extends TestCase
{
    use RefreshDatabase;

    private const ALBUM = 'aaaaaaaa-1111-4111-8111-111111111111';

    private const RELEASE = 'bbbbbbbb-1111-4111-8111-111111111111';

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
            'catalogue_search.ttl_seconds' => 900,
            'catalogue_search.retention_seconds' => 604800,
            'musicbrainz_transport.enabled' => false,
            'services.musicbrainz.base_url' => self::URL,
            'services.musicbrainz.contact' => 'https://example.com',
            'services.musicbrainz.timeout' => 15,
            'cache.stores.database.connection' => config('database.default'),
        ]);

        Http::preventStrayRequests();
    }

    private function albumKey(): string
    {
        return 'catalogue:refresh:album:'.self::ALBUM;
    }

    private function searchKey(int $offset = 0): string
    {
        return 'catalogue:search:release-group:v1:'.hash('sha256', json_encode(['Radiohead', 25, $offset], JSON_THROW_ON_ERROR));
    }

    private function payload(): array
    {
        return [
            'id' => self::ALBUM,
            'title' => 'In Rainbows',
            'first-release-date' => '2007-10-10',
            'primary-type' => 'Album',
            'secondary-types' => [],
            'artist-credit' => [[
                'name' => 'Radiohead',
                'joinphrase' => '',
                'artist' => [
                    'id' => '22222222-2222-4222-8222-222222222222',
                    'name' => 'Radiohead',
                    'sort-name' => 'Radiohead',
                ],
            ]],
        ];
    }

    private function searchPayload(int $offset = 0): array
    {
        return [
            'count' => 100,
            'offset' => $offset,
            'release-groups' => [['id' => self::ALBUM, 'title' => 'In Rainbows']],
        ];
    }

    public function test_fresh_album_bypasses_occupied_lock(): void
    {
        $album = Album::factory()->create(['musicbrainz_id' => self::ALBUM, 'last_synced_at' => now()]);
        Http::fake();
        $owner = Cache::store('database')->lock($this->albumKey(), 120);
        $this->assertTrue($owner->get());

        try {
            $this->assertSame($album->id, app(CatalogueService::class)->album(strtoupper(self::ALBUM))->id);
            Http::assertNothingSent();
            $this->assertFalse(Cache::store('database')->lock($this->albumKey(), 120)->get());
        } finally {
            $owner->release();
        }
    }

    public function test_occupied_album_lock_serves_stale_data_without_http(): void
    {
        $album = Album::factory()->create(['musicbrainz_id' => self::ALBUM, 'last_synced_at' => now()->subDays(2)]);
        Http::fake();
        $owner = Cache::store('database')->lock($this->albumKey(), 120);
        $this->assertTrue($owner->get());

        try {
            $result = app(CatalogueService::class)->album(self::ALBUM);
            $this->assertSame($album->id, $result->id);
            $this->assertTrue($result->last_synced_at->equalTo($album->fresh()->last_synced_at));
            Http::assertNothingSent();
            $this->assertFalse(Cache::store('database')->lock($this->albumKey(), 120)->get());
        } finally {
            $owner->release();
        }
    }

    public function test_occupied_release_lock_serves_stale_data(): void
    {
        $release = Release::factory()->create(['musicbrainz_id' => self::RELEASE, 'last_synced_at' => now()->subDays(2)]);
        Http::fake();
        $owner = Cache::store('database')->lock('catalogue:refresh:release:'.self::RELEASE, 120);
        $this->assertTrue($owner->get());

        try {
            $result = app(CatalogueService::class)->release(self::RELEASE);
            $this->assertSame($release->id, $result->id);
            $this->assertTrue($result->relationLoaded('media'));
            Http::assertNothingSent();
        } finally {
            $owner->release();
        }
    }

    public function test_occupied_album_lock_without_local_data_fails_temporarily(): void
    {
        Http::fake();
        $owner = Cache::store('database')->lock($this->albumKey(), 120);
        $this->assertTrue($owner->get());

        try {
            try {
                app(CatalogueService::class)->album(self::ALBUM);
                $this->fail('Expected busy exception.');
            } catch (MusicBrainzBusyException) {
                Http::assertNothingSent();
                $this->assertDatabaseCount('albums', 0);
            }
        } finally {
            $owner->release();
        }
    }

    public function test_album_lock_covers_fetch_and_persistence_and_is_released(): void
    {
        $key = $this->albumKey();
        Http::fake(function () use ($key) {
            $this->assertFalse(Cache::store('database')->lock($key, 120)->get());

            return Http::response($this->payload());
        });
        Album::creating(function () use ($key) {
            $this->assertFalse(Cache::store('database')->lock($key, 120)->get());
        });

        app(CatalogueService::class)->album(self::ALBUM);
        Http::assertSentCount(1);
        $this->assertDatabaseCount('albums', 1);
        $next = Cache::store('database')->lock($key, 120);
        $this->assertTrue($next->get());
        $next->release();
    }

    public function test_invalid_import_releases_lock(): void
    {
        $payload = $this->payload();
        unset($payload['title']);
        Http::fake([self::URL.'/release-group/*' => Http::response($payload)]);

        try {
            app(CatalogueService::class)->album(self::ALBUM);
            $this->fail('Expected validation failure.');
        } catch (ValidationException) {
            $this->assertDatabaseCount('albums', 0);
        }

        $next = Cache::store('database')->lock($this->albumKey(), 120);
        $this->assertTrue($next->get());
        $next->release();
    }

    public function test_busy_search_serves_stale_without_extending_retention(): void
    {
        $cache = Cache::store('database');
        $key = $this->searchKey();
        $entry = ['data' => $this->searchPayload(), 'fetched_at' => now()->subMinutes(16)->timestamp];
        $cache->put($key, $entry, 604800 - 960);
        $expiration = DB::table('cache')->value('expiration');
        Http::fake();
        $owner = $cache->lock('catalogue:refresh:'.$key, 120);
        $this->assertTrue($owner->get());

        try {
            $result = app(CatalogueSearchService::class)->search('Radiohead');
            $this->assertTrue($result['stale']);
            $this->assertSame('cache', $result['source']);
            $this->assertSame($entry['data'], $result['data']);
            $this->assertSame($expiration, DB::table('cache')->value('expiration'));
            Http::assertNothingSent();
        } finally {
            $owner->release();
        }
    }

    public function test_busy_search_without_cached_data_fails_temporarily(): void
    {
        Http::fake();
        $owner = Cache::store('database')->lock('catalogue:refresh:'.$this->searchKey(), 120);
        $this->assertTrue($owner->get());

        try {
            try {
                app(CatalogueSearchService::class)->search('Radiohead');
                $this->fail('Expected busy exception.');
            } catch (MusicBrainzBusyException) {
                Http::assertNothingSent();
                $this->assertDatabaseCount('cache', 0);
            }
        } finally {
            $owner->release();
        }
    }

    public function test_search_lock_is_scoped_to_page_and_released_after_success(): void
    {
        $cache = Cache::store('database');
        $first = $cache->lock('catalogue:refresh:'.$this->searchKey(), 120);
        $this->assertTrue($first->get());
        Http::fake(function () use ($cache) {
            $this->assertFalse($cache->lock('catalogue:refresh:'.$this->searchKey(25), 120)->get());

            return Http::response($this->searchPayload(25));
        });

        try {
            $result = app(CatalogueSearchService::class)->search('Radiohead', 25, 25);
            $this->assertSame('upstream', $result['source']);
            $this->assertSame(25, $result['data']['offset']);
            Http::assertSentCount(1);
            $next = $cache->lock('catalogue:refresh:'.$this->searchKey(25), 120);
            $this->assertTrue($next->get());
            $next->release();
        } finally {
            $first->release();
        }
    }
}
