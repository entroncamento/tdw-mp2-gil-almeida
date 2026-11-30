<?php

namespace Tests\Feature;

use App\Services\MusicBrainz\MusicBrainzBusyException;
use App\Services\MusicBrainz\MusicBrainzClient;
use App\Services\MusicBrainz\MusicBrainzSearchClient;
use App\Services\MusicBrainz\MusicBrainzTransport;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class MusicBrainzTransportTest extends TestCase
{
    use RefreshDatabase;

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
            'musicbrainz_transport.enabled' => true,
            'musicbrainz_transport.interval_ms' => 0,
            'musicbrainz_transport.backoff_ms' => 0,
            'musicbrainz_transport.max_wait_ms' => 0,
            'services.musicbrainz.base_url' => 'https://musicbrainz.org/ws/2',
            'services.musicbrainz.contact' => 'https://example.com',
            'services.musicbrainz.timeout' => 15,
        ]);

        Http::preventStrayRequests();
    }

    private function send(): Response
    {
        return app(MusicBrainzTransport::class)->send(fn () => Http::get('https://musicbrainz.org/ws/2/release-group'));
    }

    public function test_retries_503_once_and_recovers(): void
    {
        Http::fakeSequence()->pushStatus(503)->push(['ok' => true]);
        $this->assertSame(200, $this->send()->status());
        Http::assertSentCount(2);
    }

    public function test_retries_429_at_most_once(): void
    {
        Http::fakeSequence()->pushStatus(429)->pushStatus(429);
        $this->assertSame(429, $this->send()->status());
        Http::assertSentCount(2);
    }

    public function test_does_not_retry_permanent_errors(): void
    {
        Http::fakeSequence()->pushStatus(404);
        $this->assertSame(404, $this->send()->status());
        Http::assertSentCount(1);
    }

    public function test_long_retry_after_skips_retry_and_blocks_next_call(): void
    {
        Http::fakeSequence()->push([], 503, ['Retry-After' => '60']);
        $this->assertSame(503, $this->send()->status());
        $this->assertGreaterThan(microtime(true) + 50, Cache::store('database')->get(MusicBrainzTransport::NEXT_KEY));
        try {
            $this->send();
            $this->fail('Expected cooldown rejection.');
        } catch (MusicBrainzBusyException $e) {
            $this->assertStringContainsString('cooldown', $e->getMessage());
        }
        Http::assertSentCount(1);
    }

    public function test_http_date_retry_after_is_respected(): void
    {
        Http::fakeSequence()->push([], 429, ['Retry-After' => gmdate('D, d M Y H:i:s', time() + 120).' GMT']);
        $this->assertSame(429, $this->send()->status());
        $this->assertGreaterThan(microtime(true) + 100, Cache::store('database')->get(MusicBrainzTransport::NEXT_KEY));
        Http::assertSentCount(1);
    }

    public function test_occupied_lock_prevents_http(): void
    {
        $lock = Cache::store('database')->lock(MusicBrainzTransport::LOCK_KEY, 90);
        $this->assertTrue($lock->get());
        try {
            $this->expectException(MusicBrainzBusyException::class);
            $this->send();
        } finally {
            $lock->release();
            Http::assertNothingSent();
        }
    }

    public function test_interval_is_shared_across_calls(): void
    {
        config(['musicbrainz_transport.interval_ms' => 1100]);
        Http::fakeSequence()->pushStatus(200);
        $this->assertSame(200, $this->send()->status());
        try {
            $this->send();
            $this->fail('Expected minimum interval rejection.');
        } catch (MusicBrainzBusyException $e) {
            $this->assertStringContainsString('cooldown', $e->getMessage());
        }
        Http::assertSentCount(1);
    }

    public function test_consecutive_failures_increase_cooldown_and_success_resets_it(): void
    {
        config(['musicbrainz_transport.backoff_ms' => 2000]);
        $cache = Cache::store('database');
        Http::fakeSequence()->pushStatus(503)->pushStatus(429)->pushStatus(200)->pushStatus(503);

        foreach ([2, 4] as $expected) {
            $before = microtime(true);
            $this->assertContains($this->send()->status(), [429, 503]);
            $this->assertGreaterThanOrEqual($before + $expected, $cache->get(MusicBrainzTransport::NEXT_KEY));
            $this->assertLessThanOrEqual(microtime(true) + $expected, $cache->get(MusicBrainzTransport::NEXT_KEY));
            // Simulate expiration of the waiting window without sleeping.
            $cache->forget(MusicBrainzTransport::NEXT_KEY);
        }

        $this->assertSame(200, $this->send()->status());
        $this->assertNull($cache->get(MusicBrainzTransport::FAILURES_KEY));
        $cache->forget(MusicBrainzTransport::NEXT_KEY);
        $this->assertSame(503, $this->send()->status());
        $this->assertSame(1, $cache->get(MusicBrainzTransport::FAILURES_KEY));
        Http::assertSentCount(4);
    }

    public function test_progressive_backoff_is_capped_but_upstream_retry_after_is_not(): void
    {
        config([
            'musicbrainz_transport.backoff_ms' => 2000,
            'musicbrainz_transport.max_backoff_ms' => 5000,
        ]);
        $cache = Cache::store('database');
        $cache->put(MusicBrainzTransport::FAILURES_KEY, 5, 300);
        Http::fakeSequence()->pushStatus(503)->push([], 503, ['Retry-After' => '60']);

        $before = microtime(true);
        $this->assertSame(503, $this->send()->status());
        $this->assertGreaterThanOrEqual($before + 5, $cache->get(MusicBrainzTransport::NEXT_KEY));
        $this->assertLessThanOrEqual(microtime(true) + 5, $cache->get(MusicBrainzTransport::NEXT_KEY));
        $cache->forget(MusicBrainzTransport::NEXT_KEY);
        $this->assertSame(503, $this->send()->status());
        $this->assertGreaterThanOrEqual(59, app(MusicBrainzTransport::class)->retryAfterHint());
        Http::assertSentCount(2);
    }

    public function test_all_three_client_methods_share_transport(): void
    {
        $mbid = '11111111-1111-4111-8111-111111111111';
        Http::fakeSequence()
            ->pushStatus(503)->push(['id' => $mbid])
            ->pushStatus(503)->push(['id' => $mbid])
            ->pushStatus(503)->push(['count' => 0, 'offset' => 0, 'release-groups' => []]);
        $client = app(MusicBrainzClient::class);
        $this->assertSame($mbid, $client->releaseGroup($mbid)['id']);
        $this->assertSame($mbid, $client->release($mbid)['id']);
        $this->assertSame(0, app(MusicBrainzSearchClient::class)->releaseGroups('Radiohead', 25, 0)['count']);
        Http::assertSentCount(6);
    }
}
