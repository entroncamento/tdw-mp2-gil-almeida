<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\HandlesCatalogueFailures;
use App\Http\Resources\AlbumResource;
use App\Models\Album;
use App\Services\Catalogue\CatalogueService;
use App\Services\Library\ProfileFavourites;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class LinerNotesController extends Controller
{
    use HandlesCatalogueFailures;

    private const AVATAR_PRESETS = ['vinyl', 'cassette', 'headphones', 'waveform', 'disc', 'equalizer'];

    public function show(Request $request): JsonResponse
    {
        $user = $request->user();
        $profile = DB::table('liner_notes_profiles as profile')
            ->leftJoin('liner_notes_picks as pick', 'profile.user_id', '=', 'pick.user_id')
            ->where('profile.user_id', $user->id)
            ->get(['profile.tagline', 'profile.liked_share_id', 'pick.role', 'pick.album_id', 'pick.note']);
        $picks = $profile->whereNotNull('album_id');
        $albums = Album::with('artists')->whereIn('id', $picks->pluck('album_id'))->get()->keyBy('id');
        $likedIds = DB::table('liner_notes_liked_albums')->where('user_id', $user->id)->orderBy('position')->pluck('album_id');
        $liked = Album::with('artists')->whereIn('id', $likedIds)->get()->keyBy('id');
        $latest = $user->listeningEvents()->selectRaw('album_id, max(listened_at) as latest')
            ->groupBy('album_id')->orderByDesc('latest')->orderByDesc('album_id')->limit(4)->get();
        $recent = Album::with('artists')->whereIn('id', $latest->pluck('album_id'))->get()->keyBy('id');

        return response()->json(['data' => [
            'name' => $user->name,
            'avatar_preset' => $user->avatar_preset,
            'username' => $user->username,
            'can_manage_users' => $user->canAccessBackoffice(),
            'badges' => \Illuminate\Support\Facades\DB::table('profile_badges')->where('user_id', $user->id)
                ->orderBy('id')->get(['badge', 'serial']),
            'tagline' => $profile->first()?->tagline,
            'picks' => $picks->filter(fn ($pick) => $albums->has($pick->album_id))->map(fn ($pick) => [
                'role' => $pick->role, 'album' => new AlbumResource($albums[$pick->album_id]), 'note' => $pick->note,
            ])->values(),
            'liked_share_id' => $profile->first()?->liked_share_id,
            'liked' => $likedIds->filter(fn ($id) => $liked->has($id))
                ->map(fn ($id) => new AlbumResource($liked[$id]))->values(),
            'rotation' => $latest->filter(fn ($row) => $recent->has($row->album_id))
                ->map(fn ($row) => new AlbumResource($recent[$row->album_id]))->values(),
        ]])->header('Cache-Control', 'private, no-store');
    }

    public function update(Request $request, CatalogueService $catalogue): JsonResponse
    {
        $featured = $request->has('featured');
        $input = $request->validate([
            'avatar_preset' => 'sometimes|nullable|string|in:'.implode(',', self::AVATAR_PRESETS),
            'tagline' => 'present|nullable|string|max:120',
            'featured' => $featured ? 'array|list|max:4' : 'prohibited',
            'featured.*' => 'required|uuid|distinct:ignore_case',
            'liked_public' => 'sometimes|boolean',
            'liked' => 'sometimes|array|list|max:100',
            'liked.*' => 'required|uuid|distinct:ignore_case',
            'picks' => $featured ? 'prohibited' : 'present|array|list|max:3',
            'picks.*' => 'required|array:role,mbid,note',
            'picks.*.role' => 'required|in:on_repeat,changed_my_taste,hidden_gem|distinct',
            'picks.*.mbid' => 'required|uuid|distinct:ignore_case',
            'picks.*.note' => 'present|nullable|string|max:280',
        ]);
        if (str_contains($input['tagline'] ?? '', "\0") || collect($input['picks'] ?? [])->contains(fn ($pick) => str_contains($pick['note'] ?? '', "\0"))) {
            throw ValidationException::withMessages(['picks' => 'Profile text cannot contain null bytes.']);
        }

        return $this->resolve(function () use ($request, $catalogue, $input, $featured) {
            $id = $request->user()->id;
            $rows = [];
            $picks = $featured ? array_map(fn ($mbid, $index) => [
                'role' => ProfileFavourites::SLOTS[$index], 'mbid' => $mbid, 'note' => null,
            ], $input['featured'], array_keys($input['featured'])) : $input['picks'];
            foreach ($picks as $pick) {
                $mbid = strtolower($pick['mbid']);
                $album = Album::where('musicbrainz_id', $mbid)->first() ?? $catalogue->album($mbid);
                $rows[] = ['user_id' => $id, 'role' => $pick['role'], 'album_id' => $album->id, 'note' => $pick['note']];
            }

            $likedRows = [];
            if (array_key_exists('liked', $input)) {
                $likedIds = array_map('strtolower', $input['liked']);
                $albums = Album::whereIn('musicbrainz_id', $likedIds)->get()->keyBy('musicbrainz_id');
                foreach ($likedIds as $position => $mbid) {
                    $album = $albums->get($mbid) ?? $catalogue->album($mbid);
                    $likedRows[$album->id] ??= ['user_id' => $id, 'album_id' => $album->id, 'position' => $position];
                }
            }

            DB::transaction(function () use ($id, $input, $rows, $featured, $likedRows) {
                $profiles = DB::table('liner_notes_profiles');
                $profiles->upsert([['user_id' => $id, 'tagline' => $input['tagline']]], ['user_id'], ['tagline']);
                if ($featured) {
                    $current = DB::table('liner_notes_picks')->where('user_id', $id)->get()->keyBy('album_id');
                    $archived = json_decode($profiles->where('user_id', $id)->value('archived_notes'), true, flags: JSON_THROW_ON_ERROR);
                    $nextIds = array_column($rows, 'album_id');
                    foreach ($current as $pick) {
                        if ($pick->note !== null && ! in_array($pick->album_id, $nextIds, true)) {
                            $archived[] = ['album_id' => $pick->album_id, 'role' => $pick->role, 'note' => $pick->note];
                        }
                    }
                    foreach ($rows as &$row) {
                        $row['note'] = $current->get($row['album_id'])?->note;
                    }
                    unset($row);
                    $profiles->where('user_id', $id)->update(['archived_notes' => json_encode($archived, JSON_THROW_ON_ERROR)]);
                }
                $picks = DB::table('liner_notes_picks')->where('user_id', $id);
                if (! $featured) {
                    $picks->where('role', '!=', 'fourth_favourite');
                }
                $picks->delete();
                if (array_key_exists('liked_public', $input)) {
                    $profile = $profiles->where('user_id', $id);
                    $share = $input['liked_public'] ? ($profile->value('liked_share_id') ?? (string) Str::uuid()) : null;
                    $profile->update(['liked_share_id' => $share]);
                }
                if (array_key_exists('liked', $input)) {
                    DB::table('liner_notes_liked_albums')->where('user_id', $id)->delete();
                    DB::table('liner_notes_liked_albums')->insert($likedRows);
                }
                DB::table('liner_notes_picks')->insert($rows);
                if (array_key_exists('avatar_preset', $input)) {
                    DB::table('users')->where('id', $id)->update(['avatar_preset' => $input['avatar_preset']]);
                }
            });

            if (array_key_exists('avatar_preset', $input)) {
                $request->user()->avatar_preset = $input['avatar_preset'];
            }

            return $this->show($request);
        }, true);
    }
}
