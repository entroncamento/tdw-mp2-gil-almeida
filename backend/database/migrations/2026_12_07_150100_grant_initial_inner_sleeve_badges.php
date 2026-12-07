<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    private const USERNAMES = ['carlos_teixeira', 'mat_ilde', 'tomasbirra'];

    public function up(): void
    {
        $ids = DB::table('users')->whereIn('username', self::USERNAMES)->pluck('id');

        foreach ($ids as $id) {
            DB::table('profile_badges')->insertOrIgnore([
                'user_id' => $id,
                'badge' => 'inner_sleeve',
            ]);
        }
    }

    public function down(): void
    {
        DB::table('profile_badges')
            ->where('badge', 'inner_sleeve')
            ->whereIn('user_id', DB::table('users')->select('id')->whereIn('username', self::USERNAMES))
            ->delete();
    }
};
