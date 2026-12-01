<?php

namespace Tests\Feature;

use App\Jobs\IngestArtistPage;
use App\Models\Album;
use App\Services\MusicBrainz\AlbumImporter;
use App\Services\MusicBrainz\ArtistDiscographyClient;
use App\Services\MusicBrainz\MusicBrainzTransport;
use Illuminate\Contracts\Queue\Job;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Mockery;
use RuntimeException;
use Tests\TestCase;

class CatalogueIngestionTest extends TestCase
{
    use RefreshDatabase;

    private const ARTIST = '11111111-1111-4111-8111-111111111111';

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
            'services.musicbrainz.contact' => 'https://example.com',
            'musicbrainz_transport.enabled' => false,
            'queue.connections.database.connection' => config('database.default'),
        ]);
        Http::preventStrayRequests();
    }

    private function ingestion(): object
    {
        return DB::table('catalogue_ingestions')->where('artist_mbid', self::ARTIST)->first();
    }

    private function job(?object $run = null): IngestArtistPage
    {
        $run ??= $this->ingestion();

        return new IngestArtistPage($run->id, $run->generation, $run->next_offset);
    }

    private function process(IngestArtistPage $job): void
    {
        $job->handle(app(ArtistDiscographyClient::class), app(AlbumImporter::class), app(MusicBrainzTransport::class));
    }

    private function group(string $title): array
    {
        return [
            'id' => (string) Str::uuid(),
            'title' => $title,
            'first-release-date' => '2000',
            'primary-type' => 'Album',
            'secondary-types' => [],
            'artist-credit' => [[
                'name' => 'Test artist',
                'joinphrase' => '',
                'artist' => ['id' => self::ARTIST, 'name' => 'Test artist'],
            ]],
        ];
    }

    private function page(array $groups, int $offset, int $total): array
    {
        return ['release-groups' => $groups, 'release-group-offset' => $offset, 'release-group-count' => $total];
    }

    public function test_command_persists_one_job_without_contacting_provider(): void
    {
        $this->artisan('rotation:ingest-artist', ['mbid' => self::ARTIST])->assertSuccessful();
        $this->artisan('rotation:ingest-artist', ['mbid' => self::ARTIST])->assertFailed();
        $this->assertDatabaseCount('catalogue_ingestions', 1);
        $this->assertDatabaseCount('jobs', 1);
        $this->assertDatabaseHas('jobs', ['queue' => 'catalogue']);
        Http::assertNothingSent();
    }

    public function test_pages_advance_by_actual_count_and_duplicate_delivery_is_ignored(): void
    {
        $this->artisan('rotation:ingest-artist', ['mbid' => self::ARTIST])->assertSuccessful();
        $first = $this->job();
        Http::fakeSequence()->push($this->page([$this->group('First')], 0, 2))
            ->push($this->page([$this->group('Second')], 1, 2));
        $this->process($first);
        $this->assertSame(1, $this->ingestion()->next_offset);
        $this->assertDatabaseCount('jobs', 2); // Direct invocation does not acknowledge the original job.
        $this->process($first);
        $this->process($this->job());
        $this->assertDatabaseHas('catalogue_ingestions', ['status' => 'completed', 'next_offset' => 2, 'imported' => 2, 'skipped' => 0]);
        $this->assertDatabaseCount('albums', 2);
        $this->assertDatabaseCount('releases', 0);
        Http::assertSentCount(2);
    }

    public function test_existing_album_is_not_overwritten(): void
    {
        $group = $this->group('Original');
        app(AlbumImporter::class)->import($group);
        $group['title'] = 'Changed browse title';
        $this->artisan('rotation:ingest-artist', ['mbid' => self::ARTIST])->assertSuccessful();
        Http::fakeSequence()->push($this->page([$group], 0, 1));
        $this->process($this->job());
        $this->assertSame('Original', Album::firstOrFail()->title);
        $this->assertDatabaseHas('catalogue_ingestions', ['imported' => 0, 'skipped' => 1, 'status' => 'completed']);
    }

    public function test_throttle_releases_job_without_advancing_cursor(): void
    {
        $this->artisan('rotation:ingest-artist', ['mbid' => self::ARTIST])->assertSuccessful();
        Http::fakeSequence()->push([], 503, ['Retry-After' => '90']);
        $queueJob = Mockery::mock(Job::class);
        $queueJob->shouldReceive('release')->once()->with(90);
        $job = $this->job();
        $job->setJob($queueJob);
        $this->process($job);
        $this->assertDatabaseHas('catalogue_ingestions', ['status' => 'queued', 'next_offset' => 0, 'imported' => 0]);
        $this->assertDatabaseCount('albums', 0);
    }

    public function test_invalid_page_rolls_back_all_imports_and_cursor(): void
    {
        $this->artisan('rotation:ingest-artist', ['mbid' => self::ARTIST])->assertSuccessful();
        $invalid = $this->group('Invalid');
        unset($invalid['artist-credit']);
        Http::fakeSequence()->push($this->page([$this->group('Valid'), $invalid], 0, 2));
        try {
            $this->process($this->job());
            $this->fail('Invalid group should fail validation.');
        } catch (ValidationException) {
            $this->assertDatabaseCount('albums', 0);
            $this->assertDatabaseCount('artists', 0);
            $this->assertDatabaseHas('catalogue_ingestions', ['next_offset' => 0, 'imported' => 0]);
            $this->assertDatabaseCount('jobs', 1);
        }
    }

    public function test_resume_invalidates_old_jobs_and_preserves_cursor(): void
    {
        $this->artisan('rotation:ingest-artist', ['mbid' => self::ARTIST])->assertSuccessful();
        Http::fakeSequence()->push($this->page([$this->group('First')], 0, 2));
        $this->process($this->job());
        $old = $this->job();
        $old->failed(new RuntimeException('worker exhausted attempts'));
        $this->assertDatabaseHas('catalogue_ingestions', ['status' => 'failed', 'next_offset' => 1]);
        $this->artisan('rotation:ingest-artist', ['mbid' => self::ARTIST, '--resume' => true])->assertSuccessful();
        $this->assertNotSame($old->generation, $this->ingestion()->generation);
        $this->process($old);
        $old->failed(new RuntimeException('old failure'));
        $this->assertDatabaseHas('catalogue_ingestions', ['status' => 'queued', 'next_offset' => 1, 'imported' => 1]);
        Http::assertSentCount(1);
    }

    public function test_empty_discography_completes(): void
    {
        $this->artisan('rotation:ingest-artist', ['mbid' => self::ARTIST])->assertSuccessful();
        Http::fakeSequence()->push($this->page([], 0, 0));
        $this->process($this->job());
        $this->assertDatabaseHas('catalogue_ingestions', ['status' => 'completed', 'next_offset' => 0, 'total' => 0]);
    }

    public function test_invalid_artist_is_rejected_without_job(): void
    {
        $this->artisan('rotation:ingest-artist', ['mbid' => 'invalid'])->assertFailed();
        $this->assertDatabaseCount('jobs', 0);
        Http::assertNothingSent();
    }
}
