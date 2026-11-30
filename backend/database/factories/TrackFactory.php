<?php

namespace Database\Factories;

use App\Models\Recording;
use App\Models\ReleaseMedium;
use Illuminate\Database\Eloquent\Factories\Factory;

class TrackFactory extends Factory
{
    public function definition(): array
    {
        return [
            'medium_id' => ReleaseMedium::factory(),
            'recording_id' => Recording::factory(),
            'musicbrainz_id' => fake()->uuid(),
            'position' => 1,
            'number' => '1',
            'title' => fake()->words(3, true),
            'duration_ms' => fake()->numberBetween(
                90000,
                480000
            ),
        ];
    }
}
