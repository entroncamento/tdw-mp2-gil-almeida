<?php

namespace Database\Factories;

use Illuminate\Database\Eloquent\Factories\Factory;

class RecordingFactory extends Factory
{
    public function definition(): array
    {
        return [
            'musicbrainz_id' => fake()->uuid(),
            'title' => fake()->words(3, true),
            'duration_ms' => fake()->numberBetween(
                90000,
                480000
            ),
            'last_synced_at' => now(),
        ];
    }
}
