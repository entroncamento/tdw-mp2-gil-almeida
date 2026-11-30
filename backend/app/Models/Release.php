<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Release extends Model
{
    use HasFactory;

    public function labelEntries(): HasMany
    {
        return $this->hasMany(ReleaseLabel::class)
            ->orderBy('position');
    }

    protected $fillable = [
        'album_id',
        'musicbrainz_id',
        'title',
        'release_date',
        'country',
        'barcode',
        'status',
        'disambiguation',
        'last_synced_at',
    ];

    protected function casts(): array
    {
        return [
            'last_synced_at' => 'datetime',
            'labels_synced_at' => 'datetime',
        ];
    }

    public function album(): BelongsTo
    {
        return $this->belongsTo(Album::class);
    }

    public function media(): HasMany
    {
        return $this->hasMany(ReleaseMedium::class)
            ->orderBy('position');
    }
}
