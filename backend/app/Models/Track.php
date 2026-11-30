<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Track extends Model
{
    use HasFactory;

    protected $fillable = [
        'medium_id',
        'recording_id',
        'musicbrainz_id',
        'position',
        'number',
        'title',
        'duration_ms',
    ];

    protected function casts(): array
    {
        return [
            'position' => 'integer',
            'duration_ms' => 'integer',
        ];
    }

    public function medium(): BelongsTo
    {
        return $this->belongsTo(
            ReleaseMedium::class,
            'medium_id'
        );
    }

    public function recording(): BelongsTo
    {
        return $this->belongsTo(Recording::class);
    }
}
