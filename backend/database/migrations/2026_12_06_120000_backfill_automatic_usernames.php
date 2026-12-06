<?php

use App\Services\Library\Usernames;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        Usernames::lock();
        DB::statement('CREATE UNIQUE INDEX users_username_lower_unique ON users (lower(username))');
        DB::table('users')->whereNull('username')->select('id', 'name')->chunkById(500, function ($users) {
            foreach ($users as $user) {
                DB::table('users')->where('id', $user->id)->whereNull('username')
                    ->update(['username' => Usernames::availableFor($user->name)]);
            }
        });
    }

    public function down(): void
    {
        // Keep assigned handles stable if the application is rolled back.
        DB::statement('DROP INDEX users_username_lower_unique');
    }
};
