<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\HandlesCatalogueFailures;
use App\Http\Resources\AlbumResource;
use App\Models\Album;
use App\Services\Library\ProfileFavourites;
use App\Services\Library\PublicProfile;
use App\Services\Catalogue\CatalogueService;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

final class ProfileAlbumListsController extends Controller
{
    use HandlesCatalogueFailures;

    public function index(Request $request): JsonResponse
    {
        return $this->json(['lists' => $this->lists($request->user()->id)]);
    }

    public function publicProfile(int $user): JsonResponse
    {
        return $this->publicResponse(PublicProfile::query()->where('id', $user));
    }

    public function publicProfileByUsername(string $username): JsonResponse
    {
        return $this->publicResponse(PublicProfile::query()->whereRaw('lower(username) = ?', [strtolower($username)]));
    }

    private function publicResponse(Builder $profiles): JsonResponse
    {
        $profile = $profiles->first(['id', 'name', 'avatar_preset', 'username', 'public_profile_bio']);
        if (! $profile) {
            return $this->json(null, 404);
        }

        return $this->json([
            'id' => $profile->id,
            'name' => $profile->name,
            'avatar_preset' => $profile->avatar_preset,
            'username' => $profile->username,
            'badges' => \Illuminate\Support\Facades\DB::table('profile_badges')->where('user_id', $profile->id)
                ->orderBy('id')->get(['badge', 'serial']),
            'bio' => $profile->public_profile_bio
                ? DB::table('liner_notes_profiles')->where('user_id', $profile->id)->value('tagline') : null,
            'favourites' => AlbumResource::collection(ProfileFavourites::orderedAlbums($profile->id)),
            'lists' => $this->lists($profile->id, true),
        ]);
    }

    public function visibility(Request $request): JsonResponse
    {
        $user = $request->user();

        return $this->json([
            'visible' => PublicProfile::query()->where('id', $user->id)->exists(),
            'show_bio' => (bool) $user->public_profile_bio,
        ]);
    }

    public function updateVisibility(Request $request): JsonResponse
    {
        $settings = $request->validate(['visible' => 'required|boolean', 'show_bio' => 'required|boolean']);
        DB::table('users')->where('id', $request->user()->id)->update([
            'public_profile' => $settings['visible'],
            'public_profile_bio' => $settings['show_bio'],
        ]);
        $request->user()->refresh();

        return $this->visibility($request);
    }

    public function save(Request $request, CatalogueService $catalogue, ?int $list = null): JsonResponse
    {
        $user = $request->user()->id;
        if ($list !== null) {
            abort_unless(DB::table('profile_album_lists')->where('user_id', $user)->where('id', $list)->exists(), 404);
        }
        $input = $request->validate([
            'name' => 'required|string|max:80',
            'is_public' => 'required|boolean',
            'albums' => 'present|array|list|max:100',
            'albums.*' => 'required|uuid|distinct:ignore_case',
        ]);
        if (str_contains($input['name'], "\0")) {
            throw ValidationException::withMessages(['name' => 'Invalid list name.']);
        }

        return $this->resolve(function () use ($user, $list, $input, $catalogue) {
            $mbids = array_map('strtolower', $input['albums']);
            $albums = Album::whereIn('musicbrainz_id', $mbids)->get()->keyBy('musicbrainz_id');
            $items = [];
            foreach ($mbids as $position => $mbid) {
                $album = $albums->get($mbid) ?? $catalogue->album($mbid);
                $items[$album->id] ??= ['album_id' => $album->id, 'position' => $position];
            }

            DB::transaction(function () use ($user, $list, $input, $items) {
                DB::table('users')->where('id', $user)->lockForUpdate()->first();
                $owned = DB::table('profile_album_lists')->where('user_id', $user);
                $fields = ['name' => $input['name'], 'is_public' => (bool) $input['is_public']];
                if ($list === null) {
                    if ($owned->count() >= 50) {
                        throw ValidationException::withMessages(['name' => 'You can create up to 50 album lists.']);
                    }
                    $list = DB::table('profile_album_lists')->insertGetId(['user_id' => $user] + $fields);
                } else {
                    abort_unless($owned->where('id', $list)->exists(), 404);
                    $owned->update($fields);
                    DB::table('profile_album_list_items')->where('list_id', $list)->delete();
                }
                DB::table('profile_album_list_items')->insert(array_map(fn ($item) => ['list_id' => $list] + $item, array_values($items)));
            });

            return $this->json(['lists' => $this->lists($user)]);
        }, true);
    }

    public function destroy(Request $request, int $list): JsonResponse
    {
        $user = $request->user()->id;
        DB::transaction(function () use ($user, $list) {
            DB::table('users')->where('id', $user)->lockForUpdate()->first();
            abort_unless(DB::table('profile_album_lists')->where('user_id', $user)->where('id', $list)->delete(), 404);
        });

        return $this->json(['lists' => $this->lists($user)]);
    }

    private function lists(int $user, bool $publicOnly = false): array
    {
        $query = DB::table('profile_album_lists as lists')
            ->leftJoin('profile_album_list_items as items', 'lists.id', '=', 'items.list_id')
            ->where('lists.user_id', $user);
        if ($publicOnly) {
            $query->where('lists.is_public', true);
        }
        $rows = $query->orderBy('lists.id')->orderBy('items.position')
            ->get(['lists.id', 'lists.name', 'lists.is_public', 'items.album_id']);
        $albums = Album::with('artists')->whereIn('id', $rows->pluck('album_id')->filter()->unique())->get()->keyBy('id');

        return $rows->groupBy('id')->map(function ($items) use ($albums, $publicOnly) {
            $list = $items->first();

            return [
                'id' => $list->id,
                'name' => $list->name,
                ...($publicOnly ? [] : ['is_public' => (bool) $list->is_public]),
                'albums' => $items->filter(fn ($row) => $albums->has($row->album_id))
                    ->map(fn ($row) => new AlbumResource($albums[$row->album_id]))->values(),
            ];
        })->values()->all();
    }

    private function json(?array $data, int $status = 200): JsonResponse
    {
        return response()->json(['data' => $data], $status)
            ->header('Cache-Control', 'private, no-store')->header('X-Robots-Tag', 'noindex');
    }
}
