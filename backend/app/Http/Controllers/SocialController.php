<?php

namespace App\Http\Controllers;

use App\Http\Resources\AlbumResource;
use App\Models\Album;
use App\Models\ListeningEvent;
use App\Models\Recommendation;
use App\Models\User;
use App\Services\Library\IdempotentCreation;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class SocialController extends Controller
{
    private function json(mixed $data, int $status = 200): JsonResponse
    {
        return response()->json(['data' => $data], $status)->header('Cache-Control', 'no-store');
    }

    private function failure(string $message, int $status): JsonResponse
    {
        return response()->json(['error' => ['code' => $status === 409 ? 'social_conflict' : 'not_found', 'message' => $message]], $status)->header('Cache-Control', 'no-store');
    }

    private function ownedFriends(int $id)
    {
        return DB::table('friendships')->where(fn ($query) => $query->where('low_user_id', $id)->orWhere('high_user_id', $id));
    }

    private function incomingFriends(int $id)
    {
        return $this->ownedFriends($id)->where('requested_by', '!=', $id)->whereNull('accepted_at');
    }

    public function unread(Request $request): JsonResponse
    {
        $id = $request->user()->id;

        return $this->json([
            'unread' => $this->incomingFriends($id)->whereNull('seen_at')->exists()
                || Recommendation::where('recipient_id', $id)->whereNull('seen_at')->exists(),
        ]);
    }

    public function seen(Request $request): JsonResponse
    {
        $input = $request->validate([
            'section' => 'required|in:friends,recommendations',
            'ids' => 'required|array|list|max:25',
            'ids.*' => 'required|integer|min:1|max:9007199254740991',
        ]);
        $id = $request->user()->id;
        $query = $input['section'] === 'friends' ? $this->incomingFriends($id)
            : DB::table('recommendations')->where('recipient_id', $id);
        $query->whereIn('id', $input['ids'])->whereNull('seen_at')->update(['seen_at' => now()]);

        return $this->unread($request);
    }

    private function usernameInput(Request $request): string
    {
        $input = $request->validate(['username' => ['required', 'string', 'regex:/^@?[a-zA-Z0-9_]{3,30}$/D']]);

        return strtolower(ltrim($input['username'], '@'));
    }

    public function username(Request $request): JsonResponse
    {
        return $this->json(['username' => $request->user()->username]);
    }

    public function claimUsername(Request $request): JsonResponse
    {
        $username = $this->usernameInput($request);
        $user = $request->user();
        try {
            DB::transaction(fn () => User::whereKey($user->id)->whereNull('username')->update(['username' => $username]));
        } catch (UniqueConstraintViolationException) {
            return $this->failure('Username is unavailable.', 409);
        }

        return $user->refresh()->username === $username
            ? $this->username($request)
            : $this->failure('Your username is already set.', 409);
    }

    public function lookup(Request $request): JsonResponse
    {
        $user = User::where('username', $this->usernameInput($request))
            ->whereKeyNot($request->user()->id)->first(['username', 'name', 'avatar_preset']);

        return $user ? $this->json($user->only(['username', 'name', 'avatar_preset']))
            : $this->failure('Username unavailable.', 404);
    }

    public function code(Request $request): JsonResponse
    {
        return $this->json(['code' => $request->user()->friend_code]);
    }

    public function rotateCode(Request $request): JsonResponse
    {
        $code = (string) Str::uuid();
        User::whereKey($request->user()->id)->update(['friend_code' => $code]);

        return $this->json(['code' => $code]);
    }

    public function friends(Request $request): JsonResponse
    {
        $id = $request->user()->id;
        $input = $request->validate(['offset' => ['sometimes', 'integer', 'min:0', 'max:10000']]);
        $offset = (int) ($input['offset'] ?? 0);
        $rows = $this->ownedFriends($id)->join('users as low', 'low.id', '=', 'friendships.low_user_id')
            ->join('users as high', 'high.id', '=', 'friendships.high_user_id')
            ->select('friendships.*', 'low.name as low_name', 'high.name as high_name',
                'low.avatar_preset as low_avatar', 'high.avatar_preset as high_avatar')
            ->orderByDesc('friendships.id')->offset($offset)->limit(26)->get();

        $friendIds = $rows->whereNotNull('accepted_at')->map(fn ($row) => $row->low_user_id == $id ? $row->high_user_id : $row->low_user_id);
        $publicProfiles = DB::table('profile_album_lists')->whereIn('user_id', $friendIds)
            ->where('is_public', true)->distinct()->pluck('user_id')->flip();

        return $this->json(['items' => $rows->take(25)->map(fn ($row) => [
            'id' => $row->id,
            'name' => $row->low_user_id == $id ? $row->high_name : $row->low_name,
            'avatar_preset' => $row->low_user_id == $id ? $row->high_avatar : $row->low_avatar,
            'seen' => $row->seen_at !== null,
            'status' => $row->accepted_at !== null ? 'accepted' : ($row->requested_by == $id ? 'outgoing' : 'incoming'),
            ...($row->accepted_at !== null && $publicProfiles->has($other = ($row->low_user_id == $id ? $row->high_user_id : $row->low_user_id))
                ? ['public_profile_id' => $other] : []),
        ])->values(), 'next_offset' => $rows->count() > 25 && $offset + 25 <= 10000 ? $offset + 25 : null]);
    }

    public function invite(Request $request): JsonResponse
    {
        $id = $request->user()->id;
        if ($request->has('username')) {
            $other = User::where('username', $this->usernameInput($request))->first();
        } else {
            $input = $request->validate(['code' => ['required', 'uuid']]);
            $other = User::where('friend_code', strtolower($input['code']))->first();
        }
        if (! $other || $other->id === $id) {
            return $this->failure('Friend account unavailable.', 404);
        }
        $low = min($id, $other->id);
        $high = max($id, $other->id);
        $now = now();
        DB::statement('INSERT INTO friendships (low_user_id, high_user_id, requested_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (low_user_id, high_user_id) DO NOTHING', [$low, $high, $id, $now, $now]);

        return $this->json(['requested' => true]);
    }

    public function accept(Request $request, string $friend): JsonResponse
    {
        $id = $request->user()->id;

        return DB::transaction(function () use ($id, $friend) {
            $row = $this->ownedFriends($id)->where('id', $friend)->lockForUpdate()->first();
            if (! $row || ($row->accepted_at === null && $row->requested_by == $id)) {
                return $this->failure('Friend request not found.', 404);
            }
            if ($row->accepted_at === null) {
                DB::table('friendships')->where('id', $friend)->update(['accepted_at' => now(), 'updated_at' => now()]);
            }

            return $this->json(['accepted' => true]);
        });
    }

    public function remove(Request $request, string $friend): Response|JsonResponse
    {
        return $this->ownedFriends($request->user()->id)->where('id', $friend)->delete()
            ? response()->noContent()->header('Cache-Control', 'no-store')
            : $this->failure('Friendship not found.', 404);
    }

    public function recommendations(Request $request): JsonResponse
    {
        $input = $request->validate(['direction' => ['required', 'in:incoming,outgoing'], 'offset' => ['sometimes', 'integer', 'min:0', 'max:10000']]);
        $offset = (int) ($input['offset'] ?? 0);
        $rows = Recommendation::where($input['direction'] === 'incoming' ? 'recipient_id' : 'sender_id', $request->user()->id)
            ->with(['sender:id,name,avatar_preset', 'recipient:id,name,avatar_preset', 'album.artists', 'album.genres', 'album.releases' => fn ($query) => $query->orderBy('id')->limit(1)])->orderByDesc('id')->offset($offset)->limit(26)->get();

        return $this->json(['items' => $rows->take(25)->map(fn (Recommendation $row) => [
            'id' => $row->id,
            'sender' => $row->sender->name,
            'sender_avatar' => $row->sender->avatar_preset,
            'recipient_avatar' => $row->recipient->avatar_preset,
            'edition_mbid' => $row->album->releases->first()?->musicbrainz_id,
            'seen' => $row->seen_at !== null,
            'recipient' => $row->recipient->name,
            'message' => $row->message,
            'status' => $row->status,
            'album' => new AlbumResource($row->album),
        ])->values(), 'next_offset' => $rows->count() > 25 && $offset + 25 <= 10000 ? $offset + 25 : null]);
    }

    public function suggestions(Request $request): JsonResponse
    {
        $id = $request->user()->id;
        $genres = DB::table('album_genres as liked_genres')
            ->join('album_ratings as ratings', 'ratings.album_id', '=', 'liked_genres.album_id')
            ->where('ratings.user_id', $id)->where('ratings.score', '>=', 8)->select('liked_genres.genre_id');
        $matches = DB::table('album_genres as candidate')->whereIn('candidate.genre_id', $genres)
            ->whereNotIn('candidate.album_id', DB::table('listening_events')->where('user_id', $id)->select('album_id'))
            ->whereNotIn('candidate.album_id', DB::table('wishlist_entries')->where('user_id', $id)->select('album_id'))
            ->whereNotIn('candidate.album_id', DB::table('album_ratings')->where('user_id', $id)->select('album_id'))
            ->groupBy('candidate.album_id')->selectRaw('candidate.album_id, COUNT(*) AS overlap')
            ->orderByDesc('overlap')->orderBy('candidate.album_id')->limit(20)->get();
        $albums = Album::whereIn('id', $matches->pluck('album_id'))->with(['artists', 'genres'])->get()->keyBy('id');

        return $this->json($matches->filter(fn ($row) => $albums->has($row->album_id))->map(fn ($row) => [
            'album' => new AlbumResource($albums->get($row->album_id)),
            'matching_genres' => (int) $row->overlap,
        ])->values());
    }

    public function recommend(Request $request): JsonResponse
    {
        $input = $request->validate([
            'friendship_id' => ['required', 'integer', 'min:1', 'max:9007199254740991'],
            'album_mbid' => ['required', 'uuid'],
            'message' => ['nullable', 'string', 'max:500'],
        ]);
        $id = $request->user()->id;

        return DB::transaction(function () use ($id, $input) {
            $friend = $this->ownedFriends($id)->where('id', $input['friendship_id'])->whereNotNull('accepted_at')->lockForUpdate()->first();
            if (! $friend) {
                return $this->failure('Accepted friendship not found.', 404);
            }
            // Recommendations originate on an imported album detail page; no remote HTTP under locks.
            $album = Album::where('musicbrainz_id', strtolower($input['album_mbid']))->first();
            if (! $album) {
                return $this->failure('Open the album detail before recommending it.', 404);
            }
            $recipient = $friend->low_user_id == $id ? $friend->high_user_id : $friend->low_user_id;
            $now = now();
            DB::statement('INSERT INTO recommendations (sender_id, recipient_id, album_id, message, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (sender_id, recipient_id, album_id) DO NOTHING', [$id, $recipient, $album->id, $input['message'] ?? null, 'pending', $now, $now]);

            return $this->json(['sent' => true]);
        });
    }

    public function respond(Request $request, string $recommendation, string $action): JsonResponse
    {
        $id = $request->user()->id;

        return DB::transaction(function () use ($id, $recommendation, $action) {
            $row = Recommendation::where('recipient_id', $id)->whereKey($recommendation)->lockForUpdate()->first();
            if (! $row) {
                return $this->failure('Recommendation not found.', 404);
            }
            if (($row->status === 'dismissed' && $action !== 'dismiss') || ($action === 'dismiss' && ! in_array($row->status, ['pending', 'dismissed'], true)) || ($action === 'save' && $row->status === 'listened')) {
                return $this->failure('Recommendation has already been processed.', 409);
            }
            $now = now();
            if ($action === 'save') {
                DB::statement('INSERT INTO wishlist_entries (user_id, album_id, recommendation_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (user_id, album_id) DO NOTHING', [$id, $row->album_id, $row->id, $now, $now]);
            }
            $status = match ($action) {
                'save' => 'saved', 'dismiss' => 'dismissed'
            };
            if ($row->status !== $status) {
                $row->status = $status;
                $row->save();
            }

            return $this->json(['status' => $status]);
        });
    }

    public function listen(Request $request, string $recommendation, IdempotentCreation $creation): JsonResponse
    {
        $user = $request->user();
        $events = $user->listeningEvents();

        return $creation->run(
            $request, 'recommended-listen', [$recommendation], $events,
            fn () => DB::transaction(function () use ($user, $events, $recommendation) {
                $row = Recommendation::where('recipient_id', $user->id)->whereKey($recommendation)->lockForUpdate()->first();
                if (! $row) {
                    throw new HttpResponseException($this->failure('Recommendation not found.', 404));
                }
                if ($row->status === 'dismissed') {
                    throw new HttpResponseException($this->failure('Recommendation has already been processed.', 409));
                }

                $event = $events->make(['album_id' => $row->album_id, 'listened_at' => now()]);
                $event->recommendation()->associate($row);
                $event->save();
                if ($row->status !== 'listened') {
                    $row->status = 'listened';
                    $row->save();
                }

                return $event;
            }),
            fn (ListeningEvent $event) => $this->json(['status' => 'listened', 'listening_event_id' => $event->getKey()]),
        );
    }
}
