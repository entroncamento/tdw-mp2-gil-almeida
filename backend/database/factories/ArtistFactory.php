<?php

namespace Database\Factories;

use Illuminate\Database\Eloquent\Factories\Factory;

class ArtistFactory extends Factory
{
    public function definition(): array
    {
        $name = fake()->name();

        return [
            'musicbrainz_id' => fake()->uuid(),
            'name' => $name,
            'sort_name' => $name,
            'last_synced_at' => now(),
        ];
    }
}
