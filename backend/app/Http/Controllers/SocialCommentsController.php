<?php

namespace App\Http\Controllers;

use App\Models\Album;
use App\Services\Library\PublicProfile;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class SocialCommentsController extends Controller
{
    private function target(string $kind, string $target, bool $requireVisible = true): array
    {
        if ($kind === 'profiles') {
            abort_unless(preg_match('/^[1-9][0-9]{0,17}$/D', $target), 404);
            $profiles = $requireVisible ? PublicProfile::query() : DB::table('users');
            abort_unless($profiles->where('id', $target)->exists(), 404);

            return ['profile_id', (int) $target];
        }

        abort_unless(Str::isUuid($target), 404);
        $album = Album::where('musicbrainz_id', strtolower($target))->value('id');
        abort_if($album === null, 404);

        return ['album_id', $album];
    }

    private function comments(string $column, int $id): Builder
    {
        return DB::table('social_comments')->where('social_comments.'.$column, $id);
    }

    public function index(Request $request, string $kind, string $target): JsonResponse
    {
        [$column, $id] = $this->target($kind, $target);
        $input = $request->validate(['before' => 'sometimes|integer|min:1|max:9007199254740991']);
        $rows = $this->comments($column, $id)->join('users', 'users.id', '=', 'social_comments.author_id')
            ->when(isset($input['before']), fn (Builder $query) => $query->where('social_comments.id', '<', $input['before']))
            ->orderByDesc('social_comments.id')->limit(21)->get([
                'social_comments.id', 'author_id', 'body', 'social_comments.created_at', 'users.name', 'users.avatar_preset',
            ]);
        $items = $rows->take(20)->values();

        return response()->json(['data' => [
            'items' => $items,
            'next_before' => $rows->count() > 20 ? $items->last()->id : null,
        ]])->header('Cache-Control', 'no-store');
    }

    public function store(Request $request, string $kind, string $target): JsonResponse
    {
        [$column, $id] = $this->target($kind, $target);
        $input = $request->validate(['body' => ['required', 'string', 'max:1000', 'not_regex:/\x00/']]);
        $comment = DB::table('social_comments')->insertGetId([
            $column => $id,
            'author_id' => $request->user()->id,
            'body' => $input['body'],
            'created_at' => now(),
        ]);

        return response()->json(['data' => ['id' => $comment]], 201)->header('Cache-Control', 'no-store');
    }

    public function destroy(Request $request, string $kind, string $target, string $comment): Response
    {
        [$column, $id] = $this->target($kind, $target, requireVisible: false);
        $user = $request->user()->id;
        $query = $this->comments($column, $id)->where('id', $comment);
        if ($column !== 'profile_id' || $id !== $user) {
            $query->where('author_id', $user);
        }
        abort_unless($query->delete(), 404);

        return response()->noContent()->header('Cache-Control', 'no-store');
    }
}
