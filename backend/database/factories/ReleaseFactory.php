<?php

namespace Database\Factories;

use App\Models\Album;
use Illuminate\Database\Eloquent\Factories\Factory;

class ReleaseFactory extends Factory
{
    public function definition(): array
    {
        return [
            'album_id' => Album::factory(),
            'musicbrainz_id' => fake()->uuid(),
            'title' => fake()->words(3, true),
            'release_date' => fake()->date(),
            'country' => fake()->randomElement([
                'PT', 'GB', 'US', 'DE', 'JP',
            ]),
            'barcode' => null,
            'status' => 'Official',
            'disambiguation' => null,
            'last_synced_at' => now(),
        ];
    }
}
