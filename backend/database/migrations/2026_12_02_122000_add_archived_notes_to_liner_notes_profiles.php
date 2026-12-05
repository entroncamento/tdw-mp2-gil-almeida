<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('liner_notes_profiles', function (Blueprint $table) {
            $table->jsonb('archived_notes')->default('[]');
        });
    }

    public function down(): void
    {
        Schema::table('liner_notes_profiles', function (Blueprint $table) {
            $table->dropColumn('archived_notes');
        });
    }
};
