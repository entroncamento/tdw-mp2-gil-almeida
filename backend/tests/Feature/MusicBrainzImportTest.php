<?php

namespace Tests\Feature;

use App\Models\Album;
use App\Services\MusicBrainz\AlbumImporter;
use App\Services\MusicBrainz\MusicBrainzClient;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Validation\ValidationException;
use RuntimeException;
use Tests\TestCase;

class MusicBrainzImportTest extends TestCase
{
    use RefreshDatabase;

    private const ALBUM_MBID = '6e335887-60ba-38f0-95af-fae7774336bf';

    private const ARTIST_MBID = 'a74b1b7f-71a5-4011-9441-d0b5e4122711';

    protected function beforeRefreshingDatabase(): void
    {
        $this->assertTrue(app()->environment('testing'));

        $this->assertSame(
            'pgsql',
            DB::connection()->getDriverName()
        );

        $this->assertSame(
            'rotation_test',
            DB::selectOne('SELECT current_database() AS name')->name
        );
    }

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'services.musicbrainz.base_url' => 'https://musicbrainz.org/ws/2',
            'services.musicbrainz.contact' => 'https://github.com/entroncamento',
            'services.musicbrainz.timeout' => 15,
        ]);

        Http::preventStrayRequests();
    }

    public function test_command_imports_album_and_artist(): void
    {
        Http::fake([
            'musicbrainz.org/ws/2/release-group/*' => Http::response($this->payload(), 200),
        ]);

        $this->artisan('rotation:import-album', [
            'mbid' => self::ALBUM_MBID,
        ])->assertExitCode(0);

        $this->assertDatabaseCount('albums', 1);
        $this->assertDatabaseCount('artists', 1);
        $this->assertDatabaseCount('album_artists', 1);

        $this->assertDatabaseHas('albums', [
            'musicbrainz_id' => self::ALBUM_MBID,
            'title' => 'In Rainbows',
            'first_release_date' => '2007-10-10',
        ]);

        $album = Album::with('artists')->firstOrFail();

        $this->assertSame(
            'Radiohead',
            $album->artists->first()->name
        );

        $this->assertSame(
            0,
            $album->artists->first()->pivot->position
        );

        Http::assertSentCount(1);

        Http::assertSent(fn (Request $request) => $request->method() === 'GET'
            && $request->hasHeader(
                'User-Agent',
                'Rotation/0.1.0 (https://github.com/entroncamento)'
            )
        );
    }

    public function test_repeated_import_updates_without_duplicates(): void
    {
        $updated = $this->payload();
        $updated['title'] = 'In Rainbows Updated';

        Http::fake([
            'musicbrainz.org/ws/2/release-group/*' => Http::sequence()
                ->push($this->payload(), 200)
                ->push($updated, 200),
        ]);

        $this->artisan('rotation:import-album', [
            'mbid' => self::ALBUM_MBID,
        ])->assertExitCode(0);

        $originalId = Album::firstOrFail()->id;

        $this->artisan('rotation:import-album', [
            'mbid' => self::ALBUM_MBID,
        ])->assertExitCode(0);

        $this->assertDatabaseCount('albums', 1);
        $this->assertDatabaseCount('artists', 1);
        $this->assertDatabaseCount('album_artists', 1);

        $album = Album::firstOrFail();

        $this->assertSame($originalId, $album->id);
        $this->assertSame('In Rainbows Updated', $album->title);

        Http::assertSentCount(2);
    }

    public function test_upstream_failure_preserves_existing_data(): void
    {
        $album = app(AlbumImporter::class)->import(
            $this->payload()
        );

        Http::fake([
            'musicbrainz.org/ws/2/release-group/*' => Http::response(['error' => 'Server busy'], 503),
        ]);

        $this->artisan('rotation:import-album', [
            'mbid' => self::ALBUM_MBID,
        ])
            ->expectsOutput('MusicBrainz returned HTTP 503.')
            ->assertExitCode(1);

        $this->assertDatabaseCount('albums', 1);
        $this->assertDatabaseCount('artists', 1);
        $this->assertDatabaseCount('album_artists', 1);

        $this->assertDatabaseHas('albums', [
            'id' => $album->id,
            'title' => 'In Rainbows',
        ]);

        Http::assertSentCount(1);
    }

    public function test_invalid_payload_is_rejected(): void
    {
        $payload = $this->payload();

        unset($payload['artist-credit'][0]['artist']['id']);

        try {
            app(AlbumImporter::class)->import($payload);

            $this->fail('Invalid payload should be rejected.');
        } catch (ValidationException $exception) {
            $this->assertArrayHasKey(
                'artist-credit.0.artist.id',
                $exception->errors()
            );
        }

        $this->assertDatabaseCount('albums', 0);
        $this->assertDatabaseCount('artists', 0);
        $this->assertDatabaseCount('album_artists', 0);
    }

    public function test_missing_optional_release_date_is_supported(): void
    {
        $payload = $this->payload();

        unset($payload['first-release-date']);

        $album = app(AlbumImporter::class)->import($payload);

        $this->assertNull($album->first_release_date);

        $this->assertDatabaseCount('albums', 1);
    }

    public function test_unexpected_release_group_id_is_rejected(): void
    {
        $payload = $this->payload();

        $payload['id'] = '550e8400-e29b-41d4-a716-446655440000';

        Http::fake([
            'musicbrainz.org/ws/2/release-group/*' => Http::response($payload, 200),
        ]);

        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('Unexpected release group ID.');

        app(MusicBrainzClient::class)->releaseGroup(
            self::ALBUM_MBID
        );
    }

    private function payload(): array
    {
        return [
            'id' => self::ALBUM_MBID,
            'title' => 'In Rainbows',
            'first-release-date' => '2007-10-10',
            'primary-type' => 'Album',
            'secondary-types' => [],
            'artist-credit' => [
                [
                    'name' => 'Radiohead',
                    'joinphrase' => '',
                    'artist' => [
                        'id' => self::ARTIST_MBID,
                        'name' => 'Radiohead',
                        'sort-name' => 'Radiohead',
                    ],
                ],
            ],
        ];
    }
}
