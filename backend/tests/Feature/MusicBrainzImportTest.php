<?php

namespace Tests\Feature;

use App\Models\Artist;
use App\Services\MusicBrainz\AlbumImporter;
use App\Services\MusicBrainz\MusicBrainzClient;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Http\Client\RequestException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Validation\ValidationException;
use InvalidArgumentException;
use RuntimeException;
use Tests\TestCase;

class MusicBrainzImportTest extends TestCase
{
    use RefreshDatabase;

    private const ALBUM_MBID =
        '11111111-1111-4111-8111-111111111111';

    private const ARTIST_MBID =
        '22222222-2222-4222-8222-222222222222';

    private const BASE_URL =
        'https://musicbrainz.org/ws/2';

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
            'services.musicbrainz.base_url' => self::BASE_URL,
            'services.musicbrainz.contact' => 'https://example.com',
            'services.musicbrainz.timeout' => 15,
        ]);

        Http::preventStrayRequests();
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

    public function test_command_imports_album(): void
    {
        Http::fake([
            self::BASE_URL.'/release-group/*' => Http::response($this->payload(), 200),
        ]);

        $this->artisan('rotation:import-album', [
            'mbid' => self::ALBUM_MBID,
        ])->assertExitCode(0);

        $this->assertDatabaseHas('albums', [
            'musicbrainz_id' => self::ALBUM_MBID,
            'title' => 'In Rainbows',
            'first_release_date' => '2007-10-10',
        ]);

        $this->assertDatabaseHas('artists', [
            'musicbrainz_id' => self::ARTIST_MBID,
            'name' => 'Radiohead',
        ]);

        $this->assertDatabaseCount('album_artists', 1);

        Http::assertSentCount(1);

        Http::assertSent(function (Request $request) {
            parse_str(
                parse_url($request->url(), PHP_URL_QUERY) ?? '',
                $query
            );

            return $request->method() === 'GET'
                && parse_url($request->url(), PHP_URL_PATH)
                    === '/ws/2/release-group/'.self::ALBUM_MBID
                && ($query['inc'] ?? null) === 'artist-credits+genres'
                && ($query['fmt'] ?? null) === 'json'
                && $request->hasHeader(
                    'User-Agent',
                    'Rotation/0.1.0 (https://example.com)'
                );
        });
    }

    public function test_repeated_import_updates_without_duplicates(): void
    {
        $importer = app(AlbumImporter::class);

        $payload = $this->payload();

        $first = $importer->import($payload);

        $payload['title'] = 'Updated album title';

        $second = $importer->import($payload);

        $this->assertSame($first->id, $second->id);

        $this->assertDatabaseCount('albums', 1);
        $this->assertDatabaseCount('artists', 1);
        $this->assertDatabaseCount('album_artists', 1);

        $this->assertDatabaseHas('albums', [
            'id' => $first->id,
            'title' => 'Updated album title',
        ]);
    }

    public function test_invalid_payload_is_rejected(): void
    {
        $payload = $this->payload();

        unset($payload['title']);

        try {
            app(AlbumImporter::class)->import($payload);

            $this->fail('Expected validation failure.');
        } catch (ValidationException $exception) {
            $this->assertArrayHasKey(
                'title',
                $exception->errors()
            );
        }

        $this->assertDatabaseCount('albums', 0);
        $this->assertDatabaseCount('artists', 0);
        $this->assertDatabaseCount('album_artists', 0);
    }

    public function test_missing_release_date_is_supported(): void
    {
        $payload = $this->payload();

        unset($payload['first-release-date']);

        $album = app(AlbumImporter::class)->import($payload);

        $this->assertNull($album->first_release_date);
    }

    public function test_repeated_artist_credits_are_preserved(): void
    {
        $payload = $this->payload();

        $payload['artist-credit'][0]['joinphrase'] = ' & ';

        $payload['artist-credit'][] = [
            'name' => 'Alternative credited name',
            'joinphrase' => '',
            'artist' => $payload['artist-credit'][0]['artist'],
        ];

        $album = app(AlbumImporter::class)->import($payload);

        $this->assertDatabaseCount('artists', 1);
        $this->assertDatabaseCount('album_artists', 2);

        $this->assertSame(
            [0, 1],
            $album->artists->pluck('pivot.position')->all()
        );

        $this->assertSame(
            ['Radiohead', 'Alternative credited name'],
            $album->artists->pluck('pivot.credited_name')->all()
        );
    }

    public function test_upstream_failure_does_not_create_records(): void
    {
        Http::fake([
            self::BASE_URL.'/release-group/*' => Http::response('Service unavailable', 503),
        ]);

        try {
            $payload = app(MusicBrainzClient::class)
                ->releaseGroup(self::ALBUM_MBID);

            app(AlbumImporter::class)->import($payload);

            $this->fail('Expected HTTP failure.');
        } catch (RequestException $exception) {
            $this->assertSame(
                503,
                $exception->response->status()
            );
        }

        $this->assertDatabaseCount('albums', 0);
        $this->assertDatabaseCount('artists', 0);
        $this->assertDatabaseCount('album_artists', 0);
    }

    public function test_invalid_mbid_is_rejected_before_http_request(): void
    {
        try {
            app(MusicBrainzClient::class)
                ->releaseGroup('invalid-id');

            $this->fail('Expected invalid MBID failure.');
        } catch (InvalidArgumentException $exception) {
            $this->assertSame(
                'Invalid MusicBrainz ID.',
                $exception->getMessage()
            );
        }

        Http::assertNothingSent();
    }

    public function test_failed_import_rolls_back_changes(): void
    {
        $importer = app(AlbumImporter::class);

        $payload = $this->payload();

        $album = $importer->import($payload);

        $payload['title'] = 'Changed title';

        $payload['artist-credit'][0]['artist']['id'] =
            '33333333-3333-4333-8333-333333333333';

        Artist::creating(function () {
            throw new RuntimeException(
                'Simulated artist persistence failure.'
            );
        });

        try {
            $importer->import($payload);

            $this->fail('Expected persistence failure.');
        } catch (RuntimeException $exception) {
            $this->assertSame(
                'Simulated artist persistence failure.',
                $exception->getMessage()
            );
        }

        $this->assertDatabaseHas('albums', [
            'id' => $album->id,
            'title' => 'In Rainbows',
        ]);

        $this->assertDatabaseCount('albums', 1);
        $this->assertDatabaseCount('artists', 1);
        $this->assertDatabaseCount('album_artists', 1);

        $this->assertDatabaseHas('album_artists', [
            'album_id' => $album->id,
            'artist_id' => $album->artists->first()->id,
            'position' => 0,
        ]);
    }
}
