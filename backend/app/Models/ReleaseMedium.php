<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class ReleaseMedium extends Model
{
    protected $table = 'release_media';

    use HasFactory;

    protected $fillable = [
        'release_id',
        'position',
        'format',
        'title',
        'track_count',
    ];

    protected function casts(): array
    {
        return [
            'position' => 'integer',
            'track_count' => 'integer',
        ];
    }

    public function release(): BelongsTo
    {
        return $this->belongsTo(Release::class);
    }

    public function tracks(): HasMany
    {
        return $this->hasMany(Track::class, 'medium_id')
            ->orderBy('position');
    }
}
