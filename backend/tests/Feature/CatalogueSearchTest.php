<?php

namespace Tests\Feature;

use App\Services\Catalogue\CatalogueSearchService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Http\Client\RequestException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use InvalidArgumentException;
use RuntimeException;
use Tests\TestCase;

class CatalogueSearchTest extends TestCase
{
    use RefreshDatabase;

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
            'services.musicbrainz.base_url' => self::URL,
            'services.musicbrainz.contact' => 'https://example.com',
            'services.musicbrainz.timeout' => 15,
            'cache.stores.database.connection' => config('database.default'),
        ]);

        Http::preventStrayRequests();
    }

    private function payload(string $title = 'In Rainbows', int $offset = 0): array
    {
        return [
            'count' => 100,
            'offset' => $offset,
            'release-groups' => [[
                'id' => 'aaaaaaaa-1111-4111-8111-111111111111',
                'title' => $title,
            ]],
        ];
    }

    private function search(string $query = 'Radiohead', int $limit = 25, int $offset = 0): array
    {
        return app(CatalogueSearchService::class)->search($query, $limit, $offset);
    }

    public function test_search_is_persisted_and_reused_without_http(): void
    {
        Http::fake([self::URL.'/release-group*' => Http::response($this->payload())]);

        $first = $this->search();
        $second = $this->search('  Radiohead  ');

        $this->assertSame('upstream', $first['source']);
        $this->assertSame('cache', $second['source']);
        $this->assertFalse($second['stale']);
        $this->assertSame($first['data'], $second['data']);
        $this->assertDatabaseCount('cache', 1);
        $this->assertDatabaseCount('albums', 0);
        Http::assertSentCount(1);
        Http::assertSent(function (Request $request) {
            parse_str(parse_url($request->url(), PHP_URL_QUERY) ?? '', $query);

            return parse_url($request->url(), PHP_URL_PATH) === '/ws/2/release-group'
                && ($query['query'] ?? null) === 'Radiohead'
                && ($query['limit'] ?? null) === '25'
                && ($query['offset'] ?? null) === '0'
                && ($query['fmt'] ?? null) === 'json'
                && $request->hasHeader('User-Agent', 'Rotation/0.1.0 (https://example.com)');
        });
    }

    public function test_query_limit_and_offset_are_part_of_cache_key(): void
    {
        Http::fake([self::URL.'/release-group*' => Http::sequence()
            ->push($this->payload())
            ->push($this->payload('Other'))
            ->push($this->payload('Different limit'))
            ->push($this->payload('Second page', 25))]);

        $this->search();
        $this->search('radiohead');
        $this->search('Radiohead', 10);
        $result = $this->search('Radiohead', 25, 25);

        $this->assertSame(25, $result['data']['offset']);
        $this->assertSame('Second page', $this->search('Radiohead', 25, 25)['data']['release-groups'][0]['title']);
        $this->assertDatabaseCount('cache', 4);
        Http::assertSentCount(4);
    }

    public function test_empty_search_results_are_cached(): void
    {
        Http::fake([self::URL.'/release-group*' => Http::response([
            'count' => 0, 'offset' => 0, 'release-groups' => [],
        ])]);

        $this->search();
        $this->assertSame([], $this->search()['data']['release-groups']);
        Http::assertSentCount(1);
    }

    public function test_expired_result_is_refreshed(): void
    {
        Http::fake([self::URL.'/release-group*' => Http::sequence()
            ->push($this->payload())->push($this->payload('Updated'))]);

        $this->search();
        $this->travel(16)->minutes();

        $result = $this->search();
        $this->assertSame('upstream', $result['source']);
        $this->assertSame('Updated', $result['data']['release-groups'][0]['title']);
        $this->assertSame('cache', $this->search()['source']);
        Http::assertSentCount(2);
    }

    public function test_stale_result_survives_503_and_429_without_extending_retention(): void
    {
        Http::fake([self::URL.'/release-group*' => Http::sequence()
            ->push($this->payload())->pushStatus(503)->pushStatus(429)->pushStatus(503)]);

        $original = $this->search();
        $expiration = DB::table('cache')->value('expiration');
        $this->travel(16)->minutes();

        for ($attempt = 0; $attempt < 2; $attempt++) {
            $result = $this->search();
            $this->assertTrue($result['stale']);
            $this->assertSame('cache', $result['source']);
            $this->assertSame($original['data'], $result['data']);
            $this->assertSame($expiration, DB::table('cache')->value('expiration'));
        }

        $this->travel(8)->days();
        $this->expectException(RequestException::class);
        $this->search();
    }

    public function test_stale_result_survives_connection_failure(): void
    {
        $attempt = 0;
        Http::fake(function () use (&$attempt) {
            return ++$attempt === 1
                ? Http::response($this->payload())
                : Http::failedConnection();
        });
        $this->search();
        $this->travel(16)->minutes();

        $this->assertTrue($this->search()['stale']);
    }

    public function test_503_without_cached_data_is_not_cached(): void
    {
        Http::fake([self::URL.'/release-group*' => Http::response([], 503)]);

        try {
            $this->search();
            $this->fail('Expected HTTP failure.');
        } catch (RequestException $exception) {
            $this->assertSame(503, $exception->response->status());
        }

        $this->assertDatabaseCount('cache', 0);
    }

    public function test_permanent_error_is_not_hidden(): void
    {
        Http::fake([self::URL.'/release-group*' => Http::sequence()
            ->push($this->payload())->pushStatus(400)]);

        $this->search();
        $this->travel(16)->minutes();
        $this->expectException(RequestException::class);
        $this->search();
    }

    public function test_invalid_payload_is_not_cached(): void
    {
        Http::fake([self::URL.'/release-group*' => Http::response(['count' => 1])]);

        try {
            $this->search();
            $this->fail('Expected malformed response failure.');
        } catch (RuntimeException $exception) {
            $this->assertSame('Invalid MusicBrainz search response.', $exception->getMessage());
        }

        $this->assertDatabaseCount('cache', 0);
    }

    public function test_invalid_parameters_are_rejected_before_http(): void
    {
        Http::fake();

        foreach ([[' ', 25, 0], ['Radiohead', 101, 0], ['Radiohead', 25, -1]] as $args) {
            try {
                $this->search(...$args);
                $this->fail('Expected invalid search parameters.');
            } catch (InvalidArgumentException $exception) {
                $this->assertSame('Invalid catalogue search parameters.', $exception->getMessage());
            }
        }

        Http::assertNothingSent();
        $this->assertDatabaseCount('cache', 0);
    }
}
