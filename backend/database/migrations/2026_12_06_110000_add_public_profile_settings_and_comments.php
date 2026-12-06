<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->boolean('public_profile')->nullable();
            $table->boolean('public_profile_bio')->default(false);
        });

        Schema::create('social_comments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('author_id')->constrained('users')->cascadeOnDelete();
            $table->foreignId('profile_id')->nullable()->constrained('users')->cascadeOnDelete();
            $table->foreignId('album_id')->nullable()->constrained()->cascadeOnDelete();
            $table->string('body', 1000);
            $table->timestamp('created_at');
            $table->index(['profile_id', 'id']);
            $table->index(['album_id', 'id']);
        });

        DB::statement('ALTER TABLE social_comments ADD CHECK ((profile_id IS NULL) <> (album_id IS NULL))');
    }

    public function down(): void
    {
        Schema::dropIfExists('social_comments');
        Schema::table('users', fn (Blueprint $table) => $table->dropColumn(['public_profile', 'public_profile_bio']));
    }
};
