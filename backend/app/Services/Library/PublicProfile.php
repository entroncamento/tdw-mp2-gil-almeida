<?php

namespace App\Services\Library;

use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

final class PublicProfile
{
    public static function query(): Builder
    {
        return DB::table('users')->where(function (Builder $query) {
            $query->where('public_profile', true)->orWhere(function (Builder $query) {
                $query->whereNull('public_profile')->whereExists(
                    DB::table('profile_album_lists')->selectRaw('1')
                        ->whereColumn('profile_album_lists.user_id', 'users.id')->where('is_public', true)
                );
            });
        });
    }
}
