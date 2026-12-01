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
            $table->uuid('friend_code')->nullable()->unique();
        });
        Schema::create('friendships', function (Blueprint $table) {
            $table->id();
            $table->foreignId('low_user_id')->constrained('users')->cascadeOnDelete();
            $table->foreignId('high_user_id')->constrained('users')->cascadeOnDelete();
            $table->foreignId('requested_by')->constrained('users')->cascadeOnDelete();
            $table->timestampTz('accepted_at')->nullable();
            $table->timestampsTz();
            $table->unique(['low_user_id', 'high_user_id']);
            $table->index(['high_user_id', 'id']);
            $table->index(['low_user_id', 'id']);
        });
        DB::statement('ALTER TABLE friendships ADD CONSTRAINT friendship_pair CHECK (low_user_id < high_user_id AND requested_by IN (low_user_id, high_user_id))');
        Schema::create('recommendations', function (Blueprint $table) {
            $table->id();
            $table->foreignId('sender_id')->constrained('users')->cascadeOnDelete();
            $table->foreignId('recipient_id')->constrained('users')->cascadeOnDelete();
            $table->foreignId('album_id')->constrained()->restrictOnDelete();
            $table->string('message', 500)->nullable();
            $table->string('status', 16)->default('pending');
            $table->timestampsTz();
            $table->unique(['sender_id', 'recipient_id', 'album_id']);
            $table->index(['recipient_id', 'id']);
            $table->index(['sender_id', 'id']);
            $table->index('album_id');
        });
        DB::statement("ALTER TABLE recommendations ADD CONSTRAINT recommendation_valid CHECK (sender_id <> recipient_id AND status IN ('pending', 'saved', 'dismissed', 'listened'))");
        foreach (['wishlist_entries', 'listening_events'] as $name) {
            Schema::table($name, function (Blueprint $table) {
                $table->foreignId('recommendation_id')->nullable()->constrained()->nullOnDelete();
                $table->index('recommendation_id');
            });
        }
    }

    public function down(): void
    {
        foreach (['wishlist_entries', 'listening_events'] as $name) {
            Schema::table($name, function (Blueprint $table) {
                $table->dropConstrainedForeignId('recommendation_id');
            });
        }
        Schema::dropIfExists('recommendations');
        Schema::dropIfExists('friendships');
        Schema::table('users', function (Blueprint $table) {
            $table->dropUnique(['friend_code']);
            $table->dropColumn('friend_code');
        });
    }
};
