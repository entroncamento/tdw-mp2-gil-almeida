<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('wishlist_entries', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('album_id')->constrained()->restrictOnDelete();
            $table->timestampTz('created_at')->useCurrent();
            $table->timestampTz('updated_at')->useCurrent();

            $table->unique(['user_id', 'album_id']);
            $table->index(['user_id', 'created_at', 'id']);
            $table->index('album_id');
        });

        Schema::create('listening_events', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('album_id')->constrained()->restrictOnDelete();
            $table->timestampTz('listened_at');
            $table->timestampTz('created_at')->useCurrent();
            $table->timestampTz('updated_at')->useCurrent();

            $table->index(['user_id', 'listened_at', 'id']);
            $table->index(['user_id', 'album_id']);
            $table->index('album_id');
        });

        Schema::create('album_ratings', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('album_id')->constrained()->restrictOnDelete();
            $table->smallInteger('score');
            $table->timestampTz('created_at')->useCurrent();
            $table->timestampTz('updated_at')->useCurrent();

            $table->unique(['user_id', 'album_id']);
            $table->index('album_id');
        });

        DB::statement('ALTER TABLE album_ratings ADD CONSTRAINT album_ratings_score_range CHECK (score BETWEEN 1 AND 10)');

        Schema::create('collection_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('release_id')->constrained()->restrictOnDelete();
            $table->date('acquired_on')->nullable();
            $table->text('notes')->nullable();
            $table->timestampTz('created_at')->useCurrent();
            $table->timestampTz('updated_at')->useCurrent();

            $table->index(['user_id', 'created_at', 'id']);
            $table->index(['user_id', 'release_id']);
            $table->index('release_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('collection_items');
        Schema::dropIfExists('album_ratings');
        Schema::dropIfExists('listening_events');
        Schema::dropIfExists('wishlist_entries');
    }
};
