<?php

use App\Services\Library\Usernames;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Usernames::lock();
        Schema::create('profile_badges', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->string('badge');
            $table->smallInteger('serial')->nullable()->unique();
            $table->unique(['user_id', 'badge']);
        });

        $accounts = DB::table('users')->whereNotIn('id', DB::table('demo_seed_accounts')->select('user_id'))
            ->orderBy('created_at')->orderBy('id')->limit(100)->pluck('id');

        foreach ($accounts as $index => $id) {
            DB::table('profile_badges')->insert(['user_id' => $id, 'badge' => 'first_pressing', 'serial' => $index + 1]);
        }

        $owner = DB::table('users')->where('username', 'entroncamento')->value('id');
        if ($owner !== null) {
            DB::table('profile_badges')->insert(['user_id' => $owner, 'badge' => 'owner']);
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('profile_badges');
    }
};
