<?php

namespace App\Services\Library;

use App\Models\Album;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

final class ProfileFavourites
{
    public const SLOTS = ['on_repeat', 'changed_my_taste', 'hidden_gem', 'fourth_favourite'];

    /** @return Collection<int, Album> */
    public static function orderedAlbums(int $userId): Collection
    {
        $picks = DB::table('liner_notes_picks')->where('user_id', $userId)
            ->whereIn('role', self::SLOTS)->pluck('album_id', 'role');
        $albums = Album::with('artists')->whereIn('id', $picks->values())->get()->keyBy('id');

        return collect(self::SLOTS)->map(fn (string $slot) => $albums->get($picks->get($slot)))
            ->filter()->values();
    }
}
