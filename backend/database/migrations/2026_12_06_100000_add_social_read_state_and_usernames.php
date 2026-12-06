<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', fn (Blueprint $table) => $table->string('username', 30)->nullable()->unique());
        Schema::table('friendships', fn (Blueprint $table) => $table->timestamp('seen_at')->nullable());
        Schema::table('recommendations', function (Blueprint $table) {
            $table->timestamp('seen_at')->nullable();
            $table->index(['recipient_id', 'seen_at']);
        });
    }

    public function down(): void
    {
        Schema::table('recommendations', function (Blueprint $table) {
            $table->dropIndex(['recipient_id', 'seen_at']);
            $table->dropColumn('seen_at');
        });
        Schema::table('friendships', fn (Blueprint $table) => $table->dropColumn('seen_at'));
        Schema::table('users', function (Blueprint $table) {
            $table->dropUnique(['username']);
            $table->dropColumn('username');
        });
    }
};
