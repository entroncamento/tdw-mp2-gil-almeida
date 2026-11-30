<?php

namespace Database\Factories;

use App\Models\Release;
use Illuminate\Database\Eloquent\Factories\Factory;

class ReleaseMediumFactory extends Factory
{
    public function definition(): array
    {
        return [
            'release_id' => Release::factory(),
            'position' => 1,
            'format' => 'CD',
            'title' => null,
            'track_count' => null,
        ];
    }
}
