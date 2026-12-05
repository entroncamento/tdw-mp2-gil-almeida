<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('profile_album_lists', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('name', 80);
            $table->boolean('is_public')->default(false);
            $table->index(['user_id', 'is_public']);
        });
        Schema::create('profile_album_list_items', function (Blueprint $table) {
            $table->foreignId('list_id')->constrained('profile_album_lists')->cascadeOnDelete();
            $table->foreignId('album_id')->constrained()->cascadeOnDelete();
            $table->unsignedSmallInteger('position');
            $table->primary(['list_id', 'album_id']);
            $table->unique(['list_id', 'position']);
        });

        DB::table('liner_notes_profiles')->whereExists(fn ($query) => $query
            ->selectRaw('1')->from('liner_notes_liked_albums')
            ->whereColumn('liner_notes_liked_albums.user_id', 'liner_notes_profiles.user_id'))
            ->select('user_id')->chunkById(100, function ($profiles) {
                foreach ($profiles as $profile) {
                    $id = DB::table('profile_album_lists')->insertGetId([
                        'user_id' => $profile->user_id, 'name' => 'Albums I like',
                    ]);
                    DB::table('profile_album_list_items')->insertUsing(
                        ['list_id', 'album_id', 'position'],
                        DB::table('liner_notes_liked_albums')->selectRaw('CAST(? AS bigint) AS list_id, album_id, position', [$id])
                            ->where('user_id', $profile->user_id),
                    );
                }
            }, 'user_id');
    }

    public function down(): void
    {
        Schema::dropIfExists('profile_album_list_items');
        Schema::dropIfExists('profile_album_lists');
    }
};
