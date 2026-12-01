<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        DB::statement('CREATE EXTENSION IF NOT EXISTS pg_trgm');
        DB::statement('CREATE INDEX albums_title_trgm_idx ON albums USING gin (lower(title) gin_trgm_ops)');
        DB::statement('CREATE INDEX artists_name_trgm_idx ON artists USING gin (lower(name) gin_trgm_ops)');
        DB::statement('CREATE INDEX album_artists_credit_trgm_idx ON album_artists USING gin (lower(credited_name) gin_trgm_ops)');
    }

    public function down(): void
    {
        DB::statement('DROP INDEX IF EXISTS album_artists_credit_trgm_idx');
        DB::statement('DROP INDEX IF EXISTS artists_name_trgm_idx');
        DB::statement('DROP INDEX IF EXISTS albums_title_trgm_idx');
        // pg_trgm may also be used by other application indexes.
    }
};
