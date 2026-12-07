<?php

namespace Database\Seeders;

use App\Models\Album;
use App\Models\Release;
use App\Models\User;
use App\Services\Archive\ScrobbleRow;
use App\Services\Library\ProfileFavourites;
use App\Services\Library\Usernames;
use App\Services\MusicBrainz\AlbumImporter;
use App\Services\MusicBrainz\ReleaseImporter;
use Carbon\CarbonImmutable;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use RuntimeException;

final class EvaluationSeeder extends Seeder
{
    private const ACCOUNTS = [
        'main' => ['SPINE Demo · Benito', 'vinyl'],
        'friend' => ['SPINE Demo · André', 'cassette'],
        'guest' => ['SPINE Demo · Tiago', 'headphones'],
    ];

    public function run(): void
    {
        if (! filter_var(getenv('SPINE_DEMO_ENABLED'), FILTER_VALIDATE_BOOLEAN)) {
            throw new RuntimeException('Set SPINE_DEMO_ENABLED=true explicitly to seed an evaluation database.');
        }

        $seeded = DB::transaction(function (): bool {
            Usernames::lock();
            $existing = DB::table('demo_seed_accounts')->pluck('user_id', 'slot');
            $users = [];
            foreach (self::ACCOUNTS as $slot => [$name, $avatar]) {
                $username = 'spine_demo_'.$slot;
                $email = $username.'@spine-demo.invalid';
                $matches = User::where(fn ($query) => $query
                    ->whereRaw('lower(email) = ?', [$email])
                    ->orWhereRaw('lower(username) = ?', [$username]))->get();

                if ($existing->isNotEmpty()) {
                    if ($matches->count() !== 1 || $matches->first()->id !== $existing->get($slot)
                        || $matches->first()->email !== $email || $matches->first()->username !== $username) {
                        throw new RuntimeException('The recorded demo accounts no longer match their reserved identities.');
                    }
                    continue;
                }

                if ($matches->isNotEmpty()) {
                    throw new RuntimeException('A reserved demonstration email or username is already in use.');
                }

                $variable = 'SPINE_DEMO_'.strtoupper($slot).'_PASSWORD';
                $password = getenv($variable);
                if ($password === false || mb_strlen($password) < 12 || strlen($password) > 72) {
                    throw new RuntimeException("Supply $variable with at least 12 characters and at most 72 bytes.");
                }

                $users[$slot] = new User([
                    'name' => $name, 'email' => $email, 'password' => Hash::make($password),
                ]);
                $users[$slot]->forceFill([
                    'username' => $username, 'avatar_preset' => $avatar, 'public_profile' => true,
                ])->save();
            }

            if ($existing->isNotEmpty()) {
                return false;
            }

            [$albums, $releases] = $this->catalogue();
            $date = now()->toImmutable()->subHour()->startOfHour();
            $this->profiles($users, $albums);
            $this->library($users['main']->id, $albums, $releases, $date);
            $this->social($users, $albums, $date);
            foreach ($users as $slot => $user) {
                DB::table('demo_seed_accounts')->insert(['slot' => $slot, 'user_id' => $user->id]);
            }

            return true;
        });

        $this->command?->info($seeded ? 'Evaluation data installed.' : 'Evaluation data already installed.');
    }

    private function catalogue(): array
    {
        $fixture = json_decode(file_get_contents(__DIR__.'/fixtures/spine-demo-catalogue.json'), true, flags: JSON_THROW_ON_ERROR);
        $albums = [];
        foreach ($fixture['albums'] as $key => $payload) {
            $albums[$key] = Album::where('musicbrainz_id', $payload['id'])->first()
                ?? app(AlbumImporter::class)->import($payload);
        }

        $releases = [];
        foreach ($fixture['releases'] as $key => $payload) {
            $albumKey = $payload['album'];
            unset($payload['album']);
            $release = Release::where('musicbrainz_id', $payload['id'])->first();
            if ($release === null) {
                $payload['release-group'] = $fixture['albums'][$albumKey];
                $release = app(ReleaseImporter::class)->import($payload);
            }
            if ($release->album_id !== $albums[$albumKey]->id
                || ! $release->media()->where('format', $payload['media'][0]['format'])->exists()) {
                throw new RuntimeException('An existing catalogue edition conflicts with the demonstration snapshot.');
            }
            $releases[$key] = $release;
        }

        return [$albums, $releases];
    }

    private function profiles(array $users, array $albums): void
    {
        $main = $users['main']->id;
        $friend = $users['friend']->id;

        $users['main']->forceFill(['public_profile_bio' => true])->save();
        DB::table('liner_notes_profiles')->insert([
            ['user_id' => $main, 'tagline' => 'A shelf between shoegaze, trip-hop and late-night electronics.'],
            ['user_id' => $friend, 'tagline' => null],
        ]);
        foreach (['sweet', 'monstro', 'dummy', 'space'] as $position => $album) {
            DB::table('liner_notes_picks')->insert([
                'user_id' => $main, 'role' => ProfileFavourites::SLOTS[$position], 'album_id' => $albums[$album]->id,
            ]);
        }
        foreach ([
            [$main, 'Headphones after midnight', true, ['dummy', 'sweet', 'space']],
            [$main, 'Private listening notes', false, ['kid-a', 'monstro']],
            [$friend, 'Three records to pass on', true, ['space', 'monstro', 'kid-a']],
        ] as [$user, $name, $public, $keys]) {
            $list = DB::table('profile_album_lists')->insertGetId([
                'user_id' => $user, 'name' => $name, 'is_public' => $public,
            ]);
            foreach ($keys as $position => $key) {
                DB::table('profile_album_list_items')->insert([
                    'list_id' => $list, 'album_id' => $albums[$key]->id, 'position' => $position,
                ]);
            }
        }
    }

    private function library(int $user, array $albums, array $releases, CarbonImmutable $date): void
    {
        foreach ([
            ['sweet-cd', 'NM', 'Clean copy with the original booklet.'],
            ['sweet-cd', 'VG', 'Second copy, with a scratched jewel case.'],
            ['dummy-vinyl', 'VG+', 'Sleeve has light wear along the edge.'],
            ['kid-a-cassette', 'G+', 'The J-card has a small crease.'],
        ] as $index => [$edition, $condition, $notes]) {
            DB::table('collection_items')->insert([
                'user_id' => $user, 'release_id' => $releases[$edition]->id,
                'condition' => $condition, 'notes' => $notes, 'acquired_on' => $date->subWeeks($index + 1)->toDateString(),
            ]);
        }
        DB::table('wishlist_entries')->insert(['user_id' => $user, 'album_id' => $albums['space']->id]);
        foreach (['sweet' => 10, 'dummy' => 9, 'kid-a' => 8, 'monstro' => 6] as $key => $score) {
            DB::table('album_ratings')->insert(['user_id' => $user, 'album_id' => $albums[$key]->id, 'score' => $score]);
        }

        foreach ([
            ['sweet', 'dummy', 'monstro'], ['sweet', 'kid-a'], ['dummy', 'kid-a', 'space'],
            ['monstro', 'sweet'], ['space', 'dummy', 'kid-a'], ['sweet', 'space'],
        ] as $month => $keys) {
            $day = $date->subMonthsNoOverflow($month);
            foreach ($keys as $index => $key) {
                DB::table('listening_events')->insert([
                    'user_id' => $user, 'album_id' => $albums[$key]->id,
                    'listened_at' => $day->subDays($index * 3),
                    'notes' => $month === 0 && $index === 0 ? 'Full album on headphones.' : null,
                ]);
            }
            foreach (['Dsco', 'Tekka', 'Velocity', 'Dsco'] as $index => $track) {
                $row = ScrobbleRow::make($user, [
                    'artist' => 'Sweet Trip', 'album' => $albums['sweet']->title, 'track' => $track,
                    'uts' => $day->subMinutes(24 - $index * 6)->timestamp,
                ], $date->timestamp);
                DB::table('lastfm_scrobbles')->insert($row);
            }
        }
    }

    private function social(array $users, array $albums, CarbonImmutable $date): void
    {
        $main = $users['main']->id;
        $friend = $users['friend']->id;
        $guest = $users['guest']->id;
        foreach ([
            [$main, $friend, $date->subWeeks(2)],
            [$guest, $main, null],
            [$friend, $guest, null],
        ] as [$sender, $recipient, $accepted]) {
            DB::table('friendships')->insert([
                'low_user_id' => min($sender, $recipient), 'high_user_id' => max($sender, $recipient),
                'requested_by' => $sender, 'accepted_at' => $accepted, 'created_at' => $date->subWeeks(2), 'updated_at' => $date,
            ]);
        }

        foreach ([
            [$friend, $main, 'sweet', 'pending', 'Start with Dsco, then listen to the whole side.'],
            [$friend, $main, 'dummy', 'saved', 'A record for the last train home.'],
            [$friend, $main, 'kid-a', 'listened', 'Try it on headphones from start to finish.'],
            [$friend, $main, 'space', 'dismissed', 'A quieter hour for when you need one.'],
            [$main, $friend, 'kid-a', 'pending', 'The cassette sequencing is worth a listen.'],
            [$main, $friend, 'monstro', 'saved', 'A Portuguese record I keep coming back to.'],
        ] as [$sender, $recipient, $key, $status, $message]) {
            $album = $albums[$key]->id;
            $id = DB::table('recommendations')->insertGetId([
                'sender_id' => $sender, 'recipient_id' => $recipient, 'album_id' => $album,
                'message' => $message, 'status' => $status, 'seen_at' => $status === 'pending' ? null : $date,
                'created_at' => $date->subDays(3), 'updated_at' => $date,
            ]);
            if ($status === 'saved') {
                DB::table('wishlist_entries')->insert(['user_id' => $recipient, 'album_id' => $album, 'recommendation_id' => $id]);
            }
            if ($status === 'listened') {
                DB::table('listening_events')->insert([
                    'user_id' => $recipient, 'album_id' => $album, 'recommendation_id' => $id, 'listened_at' => $date->subDays(2),
                ]);
            }
        }

        DB::table('social_comments')->insert([
            ['author_id' => $friend, 'profile_id' => $main, 'album_id' => null,
                'body' => 'That late-night list has a great opening run.', 'created_at' => $date],
            ['author_id' => $guest, 'profile_id' => null, 'album_id' => $albums['sweet']->id,
                'body' => 'The last minute of Dsco gets me every time.', 'created_at' => $date],
        ]);
    }
}
