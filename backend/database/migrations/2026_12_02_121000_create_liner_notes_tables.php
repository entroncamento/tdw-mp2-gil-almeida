<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('liner_notes_profiles', function (Blueprint $table) {
            $table->foreignId('user_id')->primary()->constrained()->cascadeOnDelete();
            $table->string('tagline', 120)->nullable();
        });

        Schema::create('liner_notes_picks', function (Blueprint $table) {
            $table->foreignId('user_id')->constrained('liner_notes_profiles', 'user_id')->cascadeOnDelete();
            $table->string('role', 24);
            $table->foreignId('album_id')->constrained()->cascadeOnDelete();
            $table->string('note', 280)->nullable();
            $table->primary(['user_id', 'role']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('liner_notes_picks');
        Schema::dropIfExists('liner_notes_profiles');
    }
};
