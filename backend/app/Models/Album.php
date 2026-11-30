<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Album extends Model
{
    use HasFactory;

    public function genres(): BelongsToMany
    {
        return $this->belongsToMany(Genre::class, 'album_genres')
            ->withPivot('vote_count')
            ->orderByPivot('vote_count', 'desc')
            ->orderBy('genres.name');
    }

    protected $fillable = [
        'musicbrainz_id',
        'title',
        'first_release_date',
        'primary_type',
        'secondary_types',
        'last_synced_at',
    ];

    protected function casts(): array
    {
        return [
            'secondary_types' => 'array',
            'last_synced_at' => 'datetime',
            'genres_synced_at' => 'datetime',
        ];
    }

    public function artists(): BelongsToMany
    {
        return $this->belongsToMany(
            Artist::class,
            'album_artists'
        )->withPivot([
            'position',
            'credited_name',
            'join_phrase',
        ])->orderByPivot('position');
    }

    public function releases(): HasMany
    {
        return $this->hasMany(Release::class);
    }
}
