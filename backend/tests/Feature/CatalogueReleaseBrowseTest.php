<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class CatalogueReleaseBrowseTest extends TestCase
{
    use RefreshDatabase;

    private const ALBUM = 'aaaaaaaa-1111-4111-8111-111111111111';

    private const OTHER_ALBUM = 'bbbbbbbb-1111-4111-8111-111111111111';

    private const RELEASE = 'cccccccc-1111-4111-8111-111111111111';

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

    public function test_browse_returns_edition_summaries_and_reuses_cache(): void
    {
        Http::fake([self::URL.'/release?*' => Http::response($this->payload())]);

        $this->getJson($this->url())->assertOk()
            ->assertJsonPath('data.0.id', self::RELEASE)
            ->assertJsonPath('data.0.media.0.format', 'CD')
            ->assertJsonPath('meta.total', 1)
            ->assertJsonPath('meta.offset', 0)
            ->assertJsonPath('meta.limit', 25)
            ->assertJsonPath('meta.next_offset', null)
            ->assertJsonPath('meta.source', 'upstream')
            ->assertJsonPath('meta.stale', false);
        $this->getJson($this->url())->assertOk()->assertJsonPath('meta.source', 'cache');
        $this->assertDatabaseCount('albums', 0);
        $this->assertDatabaseCount('releases', 0);
        $this->assertDatabaseCount('cache', 1);
        Http::assertSentCount(1);
        Http::assertSent(function (Request $request) {
            parse_str(parse_url($request->url(), PHP_URL_QUERY) ?? '', $query);

            return parse_url($request->url(), PHP_URL_PATH) === '/ws/2/release'
                && ($query['release-group'] ?? null) === self::ALBUM
                && ($query['inc'] ?? null) === 'media'
                && ($query['fmt'] ?? null) === 'json'
                && ($query['limit'] ?? null) === '25'
                && ($query['offset'] ?? null) === '0'
                && $request->hasHeader('User-Agent', 'Rotation/0.1.0 (https://example.com)');
        });
    }

    public function test_short_page_uses_actual_item_count_for_next_offset(): void
    {
        Http::fake([self::URL.'/release?*' => Http::sequence()
            ->push($this->payload(total: 30, offset: 0))
            ->push($this->payload(total: 30, offset: 1))]);
        $this->getJson($this->url())->assertOk()->assertJsonPath('meta.next_offset', 1);
        $this->getJson($this->url(offset: 1))->assertOk()->assertJsonPath('meta.next_offset', 2);
        Http::assertSentCount(2);
    }

    public function test_cache_key_includes_album_limit_and_offset(): void
    {
        Http::fake([self::URL.'/release?*' => Http::sequence()
            ->push($this->payload(total: 100))
            ->push($this->payload(total: 100))
            ->push($this->payload(total: 100))
            ->push($this->payload(total: 100, offset: 25))]);
        $this->getJson($this->url())->assertOk();
        $this->getJson($this->url(self::OTHER_ALBUM))->assertOk();
        $this->getJson($this->url(limit: 10))->assertOk();
        $this->getJson($this->url(offset: 25))->assertOk();
        $this->getJson($this->url(strtoupper(self::ALBUM)))->assertOk()->assertJsonPath('meta.source', 'cache');
        $this->assertDatabaseCount('cache', 4);
        Http::assertSentCount(4);
    }

    public function test_stale_page_survives_503_without_extending_retention(): void
    {
        Http::fake([self::URL.'/release?*' => Http::sequence()
            ->push($this->payload())->pushStatus(503)]);
        $this->getJson($this->url())->assertOk();
        $expiration = DB::table('cache')->value('expiration');
        $this->travel(16)->minutes();
        $this->getJson($this->url())->assertOk()
            ->assertJsonPath('meta.source', 'cache')
            ->assertJsonPath('meta.stale', true)
            ->assertJsonPath('data.0.id', self::RELEASE);
        $this->assertSame($expiration, DB::table('cache')->value('expiration'));
        Http::assertSentCount(2);
    }

    public function test_missing_page_on_503_returns_safe_error(): void
    {
        Http::fake([self::URL.'/release?*' => Http::response([], 503)]);
        $this->getJson($this->url())->assertStatus(503)
            ->assertJsonPath('error.code', 'catalogue_unavailable');
        $this->assertDatabaseCount('cache', 0);
    }

    public function test_empty_page_is_cached(): void
    {
        Http::fake([self::URL.'/release?*' => Http::response([
            'release-count' => 0, 'release-offset' => 0, 'releases' => [],
        ])]);
        $this->getJson($this->url())->assertOk()->assertJsonCount(0, 'data')
            ->assertJsonPath('meta.next_offset', null);
        $this->getJson($this->url())->assertOk()->assertJsonPath('meta.source', 'cache');
        Http::assertSentCount(1);
    }

    public function test_invalid_parameters_do_not_contact_provider(): void
    {
        Http::fake();
        $this->getJson($this->url('invalid'))->assertUnprocessable();
        $this->getJson($this->url(limit: 101))->assertUnprocessable();
        $this->getJson($this->url(offset: -1))->assertUnprocessable();
        Http::assertNothingSent();
    }

    public function test_malformed_page_is_rejected_without_caching(): void
    {
        Http::fake([self::URL.'/release?*' => Http::response([
            'release-count' => 1, 'release-offset' => 0, 'releases' => [],
        ])]);
        $this->getJson($this->url())->assertStatus(502)->assertJsonPath('error.code', 'upstream_error');
        $this->assertDatabaseCount('cache', 0);
    }

    public function test_busy_page_lock_returns_503_without_http(): void
    {
        Http::fake();
        $key = 'catalogue:browse:release:v1:'.hash('sha256', json_encode([self::ALBUM, 25, 0], JSON_THROW_ON_ERROR));
        $lock = Cache::store('database')->lock('catalogue:refresh:'.$key, 120);
        $this->assertTrue($lock->get());
        try {
            $this->getJson($this->url())->assertStatus(503)->assertJsonPath('error.code', 'catalogue_unavailable');
            Http::assertNothingSent();
        } finally {
            $lock->release();
        }
    }

    private function url(string $album = self::ALBUM, int $limit = 25, int $offset = 0): string
    {
        return '/api/v1/catalogue/albums/'.$album.'/releases?'.http_build_query(['limit' => $limit, 'offset' => $offset]);
    }

    private function payload(int $total = 1, int $offset = 0): array
    {
        return [
            'release-count' => $total,
            'release-offset' => $offset,
            'releases' => [[
                'id' => self::RELEASE,
                'title' => 'Example album',
                'date' => '2007-12-31',
                'country' => 'XE',
                'status' => 'Official',
                'disambiguation' => '',
                'media' => [['position' => 1, 'format' => 'CD', 'track-count' => 10]],
            ]],
        ];
    }
}
