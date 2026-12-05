<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->boolean('share_listening')->default(false);
            $table->boolean('share_ratings')->default(false);
        });
        Schema::table('listening_events', function (Blueprint $table) {
            $table->text('notes')->nullable();
        });
        Schema::table('collection_items', function (Blueprint $table) {
            $table->string('condition', 16)->nullable();
            $table->string('spine_colour', 16)->nullable();
        });
        Schema::create('edition_wishlist_entries', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('release_id')->constrained()->restrictOnDelete();
            $table->timestampsTz();
            $table->unique(['user_id', 'release_id']);
            $table->index('release_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('edition_wishlist_entries');
        Schema::table('collection_items', fn (Blueprint $table) => $table->dropColumn(['condition', 'spine_colour']));
        Schema::table('listening_events', fn (Blueprint $table) => $table->dropColumn('notes'));
        Schema::table('users', fn (Blueprint $table) => $table->dropColumn(['share_listening', 'share_ratings']));
    }
};
