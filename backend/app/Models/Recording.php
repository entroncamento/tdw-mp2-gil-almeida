<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Recording extends Model
{
    use HasFactory;

    protected $fillable = [
        'musicbrainz_id',
        'title',
        'duration_ms',
        'last_synced_at',
    ];

    protected function casts(): array
    {
        return [
            'duration_ms' => 'integer',
            'last_synced_at' => 'datetime',
        ];
    }

    public function tracks(): HasMany
    {
        return $this->hasMany(Track::class);
    }
}
