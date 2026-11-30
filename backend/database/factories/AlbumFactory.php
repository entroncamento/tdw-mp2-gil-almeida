<?php

namespace Database\Factories;

use Illuminate\Database\Eloquent\Factories\Factory;

class AlbumFactory extends Factory
{
    public function definition(): array
    {
        return [
            'musicbrainz_id' => fake()->uuid(),
            'title' => fake()->words(3, true),
            'first_release_date' => fake()->date(),
            'primary_type' => 'Album',
            'secondary_types' => [],
            'last_synced_at' => now(),
        ];
    }
}
