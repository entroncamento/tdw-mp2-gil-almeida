<?php

namespace Tests\Feature;

use App\Models\Track;
use App\Services\MusicBrainz\MusicBrainzClient;
use App\Services\MusicBrainz\ReleaseImporter;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Http\Client\RequestException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Validation\ValidationException;
use RuntimeException;
use Tests\TestCase;

class ReleaseImportTest extends TestCase
{
    use RefreshDatabase;

    private const BASE_URL = 'https://musicbrainz.org/ws/2';

    private const RELEASE_ID = '11111111-1111-4111-8111-111111111111';

    private const ALBUM_ID = '22222222-2222-4222-8222-222222222222';

    private const ARTIST_ID = '33333333-3333-4333-8333-333333333333';

    protected function beforeRefreshingDatabase(): void
    {
        $this->assertTrue(app()->environment('testing'));
        $this->assertSame('pgsql', DB::connection()->getDriverName());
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

    private function uuid(int $number): string
    {
        return sprintf('aaaaaaaa-aaaa-4aaa-8aaa-%012d', $number);
    }

    private function track(int $id, int $recordingId, int $position): array
    {
        return [
            'id' => $this->uuid($id),
            'position' => $position,
            'number' => (string) $position,
            'title' => 'Synthetic track '.$recordingId,
            'length' => 238133,
            'recording' => [
                'id' => $this->uuid($recordingId),
                'title' => 'Synthetic recording '.$recordingId,
                'length' => 238000,
            ],
        ];
    }

    private function payload(): array
    {
        return [
            'id' => self::RELEASE_ID,
            'title' => 'Synthetic CD edition',
            'date' => '2007-12-31',
            'country' => 'XE',
            'barcode' => '0123456789012',
            'status' => 'Official',
            'disambiguation' => '',
            'release-group' => [
                'id' => self::ALBUM_ID,
                'title' => 'Synthetic album',
                'first-release-date' => '2007-10-10',
                'primary-type' => 'Album',
                'secondary-types' => [],
                'artist-credit' => [[
                    'name' => 'Synthetic artist',
                    'joinphrase' => '',
                    'artist' => [
                        'id' => self::ARTIST_ID,
                        'name' => 'Synthetic artist',
                        'sort-name' => 'Synthetic artist',
                    ],
                ]],
            ],
            'media' => [[
                'position' => 1,
                'format' => 'CD',
                'title' => '',
                'track-count' => 2,
                'tracks' => [
                    $this->track(1, 101, 1),
                    $this->track(2, 102, 2),
                ],
            ]],
        ];
    }

    private function assertCatalogueCounts(int $releases, int $media, int $tracks, int $recordings): void
    {
        $this->assertDatabaseCount('albums', 1);
        $this->assertDatabaseCount('artists', 1);
        $this->assertDatabaseCount('album_artists', 1);
        $this->assertDatabaseCount('releases', $releases);
        $this->assertDatabaseCount('release_media', $media);
        $this->assertDatabaseCount('tracks', $tracks);
        $this->assertDatabaseCount('recordings', $recordings);
    }

    public function test_command_imports_complete_release(): void
    {
        Http::fake([
            self::BASE_URL.'/release/*' => Http::response($this->payload()),
        ]);

        $this->artisan('rotation:import-release', ['mbid' => self::RELEASE_ID])
            ->assertExitCode(0);

        $this->assertCatalogueCounts(1, 1, 2, 2);
        $this->assertDatabaseHas('releases', [
            'musicbrainz_id' => self::RELEASE_ID,
            'country' => 'XE',
            'release_date' => '2007-12-31',
        ]);
        $this->assertDatabaseHas('tracks', [
            'musicbrainz_id' => $this->uuid(1),
            'duration_ms' => 238133,
        ]);
        $this->assertDatabaseHas('recordings', [
            'musicbrainz_id' => $this->uuid(101),
            'duration_ms' => 238000,
        ]);

        Http::assertSentCount(1);
        Http::assertSent(function (Request $request) {
            parse_str(parse_url($request->url(), PHP_URL_QUERY) ?? '', $query);
            $includes = explode('+', $query['inc'] ?? '');

            return $request->method() === 'GET'
                && parse_url($request->url(), PHP_URL_PATH) === '/ws/2/release/'.self::RELEASE_ID
                && ($query['fmt'] ?? null) === 'json'
                && array_diff(['recordings', 'release-groups', 'artist-credits', 'media'], $includes) === [];
        });
    }

    public function test_repeated_import_preserves_release_and_recording_ids(): void
    {
        $importer = app(ReleaseImporter::class);
        $first = $importer->import($this->payload());
        $second = $importer->import($this->payload());

        $this->assertSame($first->id, $second->id);
        $this->assertSame($first->album_id, $second->album_id);
        $this->assertSame(
            $first->media->first()->tracks->pluck('recording_id')->all(),
            $second->media->first()->tracks->pluck('recording_id')->all()
        );
        $this->assertCatalogueCounts(1, 1, 2, 2);
    }

    public function test_reimport_replaces_obsolete_tracks(): void
    {
        $importer = app(ReleaseImporter::class);
        $payload = $this->payload();
        $first = $importer->import($payload);

        $payload['media'][0]['tracks'] = [$this->track(2, 102, 1)];
        $payload['media'][0]['track-count'] = 1;
        $updated = $importer->import($payload);

        $this->assertSame($first->id, $updated->id);
        $this->assertCatalogueCounts(1, 1, 1, 2);
        $this->assertDatabaseMissing('tracks', ['musicbrainz_id' => $this->uuid(1)]);
        $this->assertDatabaseHas('tracks', [
            'musicbrainz_id' => $this->uuid(2),
            'position' => 1,
        ]);
    }

    public function test_different_editions_share_recordings(): void
    {
        $importer = app(ReleaseImporter::class);
        $payload = $this->payload();
        $cd = $importer->import($payload);

        $payload['id'] = $this->uuid(200);
        $payload['title'] = 'Synthetic vinyl edition';
        $payload['media'][0]['format'] = 'Vinyl';
        $payload['media'][0]['tracks'] = [
            $this->track(3, 101, 1),
            $this->track(4, 102, 2),
        ];
        $payload['media'][0]['tracks'][0]['number'] = 'A1';
        $payload['media'][0]['tracks'][1]['number'] = 'B1';
        $vinyl = $importer->import($payload);

        $this->assertNotSame($cd->id, $vinyl->id);
        $this->assertSame($cd->album_id, $vinyl->album_id);
        $this->assertCatalogueCounts(2, 2, 4, 2);
        $this->assertSame(
            $cd->media->first()->tracks->pluck('recording_id')->all(),
            $vinyl->media->first()->tracks->pluck('recording_id')->all()
        );
        $this->assertSame(['A1', 'B1'], $vinyl->media->first()->tracks->pluck('number')->all());
    }

    public function test_multiple_discs_can_have_the_same_track_position(): void
    {
        $payload = $this->payload();
        $payload['media'][] = [
            'position' => 2,
            'format' => 'CD',
            'track-count' => 1,
            'tracks' => [$this->track(3, 103, 1)],
        ];

        $release = app(ReleaseImporter::class)->import($payload);

        $this->assertCatalogueCounts(1, 2, 3, 3);
        $this->assertSame([1, 2], $release->media->pluck('position')->all());
        $this->assertSame(1, $release->media[1]->tracks->first()->position);
    }

    public function test_incomplete_tracklist_does_not_replace_existing_data(): void
    {
        $importer = app(ReleaseImporter::class);
        $payload = $this->payload();
        $release = $importer->import($payload);
        $oldTrackId = $release->media->first()->tracks->first()->id;

        $payload['title'] = 'Invalid replacement';
        $payload['media'][0]['track-count'] = 3;

        try {
            $importer->import($payload);
            $this->fail('Expected validation failure.');
        } catch (ValidationException $exception) {
            $this->assertArrayHasKey('media.0.tracks', $exception->errors());
        }

        $this->assertCatalogueCounts(1, 1, 2, 2);
        $this->assertDatabaseHas('releases', ['id' => $release->id, 'title' => 'Synthetic CD edition']);
        $this->assertDatabaseHas('tracks', ['id' => $oldTrackId]);
    }

    public function test_persistence_failure_restores_old_tracklist(): void
    {
        $importer = app(ReleaseImporter::class);
        $payload = $this->payload();
        $release = $importer->import($payload);
        $oldMediumId = $release->media->first()->id;
        $oldTrackIds = $release->media->first()->tracks->modelKeys();

        $payload['title'] = 'Changed edition';
        $payload['release-group']['title'] = 'Changed album';
        $payload['media'][0]['tracks'][1] = $this->track(3, 103, 2);
        $payload['media'][0]['tracks'][1]['title'] = 'Trigger rollback';

        Track::creating(function (Track $track) {
            if ($track->title === 'Trigger rollback') {
                throw new RuntimeException('Simulated track persistence failure.');
            }
        });

        try {
            $importer->import($payload);
            $this->fail('Expected persistence failure.');
        } catch (RuntimeException $exception) {
            $this->assertSame('Simulated track persistence failure.', $exception->getMessage());
        }

        $this->assertCatalogueCounts(1, 1, 2, 2);
        $this->assertDatabaseHas('albums', ['id' => $release->album_id, 'title' => 'Synthetic album']);
        $this->assertDatabaseHas('releases', ['id' => $release->id, 'title' => 'Synthetic CD edition']);
        $this->assertDatabaseHas('release_media', ['id' => $oldMediumId]);
        foreach ($oldTrackIds as $id) {
            $this->assertDatabaseHas('tracks', ['id' => $id]);
        }
        $this->assertDatabaseMissing('recordings', ['musicbrainz_id' => $this->uuid(103)]);
    }

    public function test_upstream_503_preserves_existing_release(): void
    {
        $importer = app(ReleaseImporter::class);
        $release = $importer->import($this->payload());
        $oldMediumId = $release->media->first()->id;

        Http::fake([
            self::BASE_URL.'/release/*' => Http::response(['error' => 'Service unavailable'], 503),
        ]);

        try {
            $payload = app(MusicBrainzClient::class)->release(self::RELEASE_ID);
            $importer->import($payload);
            $this->fail('Expected HTTP failure.');
        } catch (RequestException $exception) {
            $this->assertSame(503, $exception->response->status());
        }

        $this->assertCatalogueCounts(1, 1, 2, 2);
        $this->assertDatabaseHas('release_media', ['id' => $oldMediumId]);
        Http::assertSentCount(1);
    }
}
