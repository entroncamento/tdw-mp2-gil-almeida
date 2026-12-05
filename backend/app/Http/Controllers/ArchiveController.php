<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\HandlesCatalogueFailures;
use App\Http\Resources\AlbumResource;
use App\Models\Album;
use App\Models\Artist;
use App\Models\CollectionItem;
use App\Models\ListeningEvent;
use App\Models\Release;
use App\Services\Archive\ArtistTrackListening;
use App\Services\Catalogue\CatalogueService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class ArchiveController extends Controller
{
    use HandlesCatalogueFailures;

    private const SIZE = 24;

    private const COLOURS = ['black', 'grey', 'white', 'brown', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink'];

    private const CONDITIONS = ['M', 'NM', 'VG+', 'VG', 'G+', 'G', 'F', 'P'];

    private function json(mixed $data): JsonResponse
    {
        return response()->json(['data' => $data])->header('Cache-Control', 'private, no-store');
    }

    private function offset(Request $request): int
    {
        return (int) ($request->validate(['offset' => ['sometimes', 'integer', 'min:0', 'max:10000']])['offset'] ?? 0);
    }

    private function page($query, int $offset, callable $map): array
    {
        $total = (clone $query)->count();
        $items = $query->offset($offset)->limit(self::SIZE)->get();
        $next = $offset + $items->count();

        return ['items' => $items->map($map)->values(), 'total' => $total, 'next_offset' => $next < $total && $next <= 10000 && $items->isNotEmpty() ? $next : null];
    }

    private function counts($rows)
    {
        return $rows->map(fn ($row) => ['label' => $row->label, 'count' => (int) $row->count] + (isset($row->mbid) ? ['mbid' => $row->mbid] : []));
    }

    private function literal(string $value): string
    {
        return '%'.str_replace(['!', '%', '_'], ['!!', '!%', '!_'], mb_strtolower($value)).'%';
    }

    public function artists(Request $request): JsonResponse
    {
        $input = $request->validate(['q' => ['nullable', 'string', 'max:120'], 'album' => ['nullable', 'uuid']]);
        $query = Artist::query();
        if (! empty($input['album'])) {
            $query->whereHas('albums', fn ($q) => $q->where('albums.musicbrainz_id', $input['album']));
        }
        if (filled($input['q'] ?? null)) {
            $query->whereRaw("lower(name) LIKE ? ESCAPE '!'", [$this->literal(trim($input['q']))]);
        }
        $query->addSelect(['albums_count' => DB::table('album_artists')->selectRaw('count(distinct album_id)')->whereColumn('artist_id', 'artists.id')])->orderBy('name')->orderBy('id');

        return $this->json($this->page($query, $this->offset($request), fn (Artist $artist) => ['mbid' => $artist->musicbrainz_id, 'name' => $artist->name, 'count' => (int) $artist->albums_count]));
    }

    public function artist(Request $request, string $mbid): JsonResponse
    {
        $artist = Artist::where('musicbrainz_id', $mbid)->firstOrFail();
        $id = $request->user()->id;
        $input = $request->validate(['scope' => ['sometimes', 'in:main,all'], 'status' => ['sometimes', 'in:all,heard,unheard']]);
        $query = Album::query()->whereIn('id', DB::table('album_artists')->where('artist_id', $artist->id)->select('album_id'));
        if (($input['scope'] ?? 'main') === 'main') {
            $query->whereIn('primary_type', ['Album', 'EP'])->where(fn ($q) => $q->whereNull('secondary_types')->orWhereRaw("secondary_types = '[]'::jsonb"));
        }
        $heard = DB::table('listening_events')->where('user_id', $id)->select('album_id');
        $total = (clone $query)->count();
        $heardCount = (clone $query)->whereIn('id', clone $heard)->count();
        $status = $input['status'] ?? 'all';
        if ($status === 'heard') {
            $query->whereIn('id', clone $heard);
        } elseif ($status === 'unheard') {
            $query->whereNotIn('id', clone $heard);
        }
        $query->with(['artists', 'genres'])->addSelect(['listen_count' => DB::table('listening_events')->selectRaw('count(*)')->where('user_id', $id)->whereColumn('album_id', 'albums.id'), 'rating' => DB::table('album_ratings')->select('score')->where('user_id', $id)->whereColumn('album_id', 'albums.id')])->orderByRaw('first_release_date ASC NULLS LAST')->orderBy('id');
        $page = $this->page($query, $this->offset($request), fn (Album $album) => ['album' => new AlbumResource($album), 'listens' => (int) $album->listen_count, 'rating' => $album->rating === null ? null : (int) $album->rating, 'type' => $album->primary_type]);

        return $this->json(['artist' => ['mbid' => $artist->musicbrainz_id, 'name' => $artist->name], 'catalogue_total' => $total, 'heard' => $heardCount, 'records' => $page]);
    }

    public function artistListening(Request $request, string $mbid, ArtistTrackListening $trackListening): JsonResponse
    {
        $input = $request->validate([
            'albums' => ['sometimes', 'array', 'max:10'],
            'albums.*' => ['required', 'uuid', 'distinct'],
        ]);
        $listening = $this->artistAlbumListens($request->user()->id, $mbid);
        $ids = array_map('strtolower', $input['albums'] ?? []);

        return $this->json($this->artistAlbumTotals($listening) + [
            'heard' => $ids === [] ? [] : $listening->whereIn('albums.musicbrainz_id', $ids)
                ->distinct()->pluck('albums.musicbrainz_id')->all(),
            'track_listening' => $trackListening->summary($request->user()->id, $mbid, $ids),
        ]);
    }

    private function artistAlbumListens(int $user, string $mbid)
    {
        $creditedAlbums = Album::query()->select('albums.id')
            ->whereHas('artists', fn ($query) => $query->where('artists.musicbrainz_id', strtolower($mbid)));
        return DB::table('listening_events')
            ->join('albums', 'albums.id', '=', 'listening_events.album_id')
            ->where('listening_events.user_id', $user)
            ->whereIn('listening_events.album_id', $creditedAlbums);
    }

    private function artistAlbumTotals($listening): array
    {
        $totals = (clone $listening)->selectRaw('count(*) as listens, count(distinct albums.musicbrainz_id) as albums')->first();
        return ['listens' => (int) $totals->listens, 'albums' => (int) $totals->albums];
    }

    public function artistListeningHistory(Request $request, string $mbid, ArtistTrackListening $trackListening): JsonResponse
    {
        $days = ['all' => null, '30d' => 30, '90d' => 90, '365d' => 365];
        $period = $request->validate(['period' => ['sometimes', Rule::in(array_keys($days))]])['period'] ?? 'all';
        $today = now('UTC')->startOfDay();
        $since = $days[$period] === null ? null : $today->copy()->subDays($days[$period] - 1)->toIso8601String();
        $bucket = in_array($period, ['30d', '90d'], true) ? 'day' : 'month';
        $user = $request->user()->id;
        $listening = $this->artistAlbumListens($user, $mbid);
        if ($since !== null) {
            $listening->where('listening_events.listened_at', '>=', $since);
        }
        $albums = (clone $listening)->selectRaw('albums.musicbrainz_id AS mbid, albums.title, count(*) AS count')
            ->groupBy('albums.id')->orderByDesc('count')->orderBy('albums.title')->orderBy('albums.musicbrainz_id')->limit(25)->get();
        $trend = (clone $listening)->selectRaw("to_char(date_trunc(?, listened_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS date, count(*) AS count", [$bucket])
            ->groupByRaw('1')->orderBy('date')->get();

        return $this->json($this->artistAlbumTotals($listening) + [
            'artist_name' => Artist::where('musicbrainz_id', strtolower($mbid))->value('name'),
            'album_rows' => $albums,
            'album_trend' => $trend,
            'track_listening' => $trackListening->summary($user, $mbid, [], $since, $bucket),
            'bucket' => $bucket,
            'from' => $since === null ? null : substr($since, 0, 10),
            'through' => $today->toDateString(),
        ]);
    }

    public function diary(Request $request): JsonResponse
    {
        $input = $request->validate(['month' => ['sometimes', 'date_format:Y-m'], 'day' => ['nullable', 'date_format:Y-m-d']]);
        $month = $input['month'] ?? now('UTC')->format('Y-m');
        $start = Carbon::createFromFormat('!Y-m', $month, 'UTC');
        $end = $start->copy()->addMonth();
        $query = ListeningEvent::where('user_id', $request->user()->id)->where('listened_at', '>=', $start)->where('listened_at', '<', $end);
        $days = (clone $query)->selectRaw("to_char(listened_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*) AS count")->groupBy('day')->orderBy('day')->get()->map(fn ($row) => ['day' => $row->day, 'count' => (int) $row->count]);
        $unique = (clone $query)->distinct()->count('album_id');
        if (! empty($input['day'])) {
            $day = Carbon::createFromFormat('!Y-m-d', $input['day'], 'UTC');
            $query->where('listened_at', '>=', $day)->where('listened_at', '<', $day->copy()->addDay());
        }
        $records = $this->page($query->with(['album.artists', 'album.genres'])->orderByDesc('listened_at')->orderByDesc('id'), $this->offset($request), fn (ListeningEvent $row) => ['id' => $row->id, 'album' => new AlbumResource($row->album), 'date' => $row->listened_at->utc()->toIso8601String(), 'notes' => $row->notes]);

        return $this->json(['month' => $month, 'days' => $days, 'listens' => $days->sum('count'), 'unique_albums' => $unique, 'records' => $records]);
    }

    public function note(Request $request, string $event): JsonResponse
    {
        $input = $request->validate(['notes' => ['present', 'nullable', 'string', 'max:2000']]);
        $row = ListeningEvent::where('user_id', $request->user()->id)->whereKey($event)->firstOrFail();
        $row->forceFill(['notes' => $input['notes']])->save();

        return $this->json(['notes' => $row->notes]);
    }

    private function friends(int $id)
    {
        return DB::table('friendships')->whereNotNull('accepted_at')->where(fn ($q) => $q->where('low_user_id', $id)->orWhere('high_user_id', $id))->selectRaw('CASE WHEN low_user_id = ? THEN high_user_id ELSE low_user_id END', [$id]);
    }

    public function club(Request $request): JsonResponse
    {
        $id = $request->user()->id;
        $settings = DB::table('users')->where('id', $id)->first(['share_listening', 'share_ratings']);
        $friends = $this->friends($id);
        $feed = ListeningEvent::query()->whereIn('user_id', clone $friends)->whereIn('user_id', DB::table('users')->where('share_listening', true)->select('id'))->with(['album.artists', 'album.genres', 'user:id,name'])->orderByDesc('listened_at')->orderByDesc('id');
        // Ratings are shared only by explicit opt-in. Show overlap of high-rated albums, not private scores.
        $affinity = DB::table('album_ratings as theirs')->join('users as u', 'u.id', '=', 'theirs.user_id')->join('album_ratings as mine', 'mine.album_id', '=', 'theirs.album_id')->where('mine.user_id', $id)->where('mine.score', '>=', 8)->where('theirs.score', '>=', 8)->where('u.share_ratings', true)->whereIn('theirs.user_id', clone $friends)->groupBy('u.id', 'u.name')->selectRaw('u.name, count(*) as shared')->orderByDesc('shared')->orderBy('u.id')->limit(20)->get()->map(fn ($row) => ['name' => $row->name, 'shared' => (int) $row->shared]);

        return $this->json(['sharing' => ['listening' => (bool) $settings->share_listening, 'ratings' => (bool) $settings->share_ratings], 'feed' => $this->page($feed, $this->offset($request), fn (ListeningEvent $row) => ['id' => $row->id, 'album' => new AlbumResource($row->album), 'date' => $row->listened_at->utc()->toIso8601String(), 'friend' => $row->user->name]), 'affinity' => $affinity]);
    }

    public function sharing(Request $request): JsonResponse
    {
        $input = $request->validate(['listening' => ['required', 'boolean'], 'ratings' => ['required', 'boolean']]);
        DB::table('users')->where('id', $request->user()->id)->update(['share_listening' => $input['listening'], 'share_ratings' => $input['ratings']]);

        return $this->json(['listening' => (bool) $input['listening'], 'ratings' => (bool) $input['ratings']]);
    }

    private function copies(int $id)
    {
        return CollectionItem::query()->where('collection_items.user_id', $id)->join('releases as r', 'r.id', '=', 'collection_items.release_id')->join('albums as a', 'a.id', '=', 'r.album_id');
    }

    public function collection(Request $request): JsonResponse
    {
        $id = $request->user()->id;
        $input = $request->validate(['order' => ['sometimes', 'in:newest,colour,decade,genre'], 'genre' => ['nullable', 'string', 'max:255'], 'decade' => ['nullable', 'regex:/^(?:[0-9]{3}0|Unknown)$/D'], 'condition' => ['nullable', 'in:M,NM,VG+,VG,G+,G,F,P,Unknown']]);
        $all = $this->copies($id);
        $decade = "CASE WHEN a.first_release_date ~ '^[0-9]{4}' THEN left(a.first_release_date, 3) || '0' ELSE 'Unknown' END";
        $genres = (clone $all)->join('album_genres as ag', 'ag.album_id', '=', 'a.id')->join('genres as g', 'g.id', '=', 'ag.genre_id')->groupBy('g.name')->selectRaw('g.name as label, count(*) as count')->orderByDesc('count')->orderBy('label')->get();
        $decades = (clone $all)->selectRaw("$decade as label, count(*) as count")->groupBy('label')->orderBy('label')->get();
        $conditions = (clone $all)->selectRaw("coalesce(collection_items.condition, 'Unknown') as label, count(*) as count")->groupBy('label')->orderBy('label')->get();
        $query = (clone $all)->select('collection_items.*')->with(['release.album.artists', 'release.album.genres', 'release.media']);
        if (! empty($input['genre'])) {
            $query->whereExists(fn ($q) => $q->from('album_genres as ag')->join('genres as g', 'g.id', '=', 'ag.genre_id')->whereColumn('ag.album_id', 'a.id')->where('g.name', $input['genre']));
        }
        if (! empty($input['decade'])) {
            $query->whereRaw("($decade) = ?", [$input['decade']]);
        }
        if (isset($input['condition'])) {
            $input['condition'] === 'Unknown'
                ? $query->whereNull('collection_items.condition')
                : $query->where('collection_items.condition', $input['condition']);
        }
        match ($input['order'] ?? 'newest') {
            'colour' => $query->orderByRaw("array_position(ARRAY['black','grey','white','brown','red','orange','yellow','green','blue','purple','pink']::varchar[], collection_items.spine_colour) NULLS LAST"),
            'decade' => $query->orderByRaw("$decade ASC"),
            'genre' => $query->orderByRaw('(SELECT min(g.name) FROM album_genres ag JOIN genres g ON g.id = ag.genre_id WHERE ag.album_id = a.id) ASC NULLS LAST'),
            default => $query->orderByDesc('collection_items.created_at'),
        };
        $records = $this->page($query->orderByDesc('collection_items.id'), $this->offset($request), fn (CollectionItem $row) => ['id' => $row->id, 'album' => new AlbumResource($row->release->album), 'edition' => $this->edition($row->release), 'condition' => $row->condition, 'colour' => $row->spine_colour]);

        return $this->json(['copies' => (clone $all)->count(), 'unique_editions' => (clone $all)->distinct()->count('collection_items.release_id'), 'genres' => $this->counts($genres), 'decades' => $this->counts($decades), 'conditions' => $this->counts($conditions), 'records' => $records]);
    }

    public function copy(Request $request, string $item): JsonResponse
    {
        $input = $request->validate(['condition' => ['present', 'nullable', 'in:'.implode(',', self::CONDITIONS)], 'colour' => ['present', 'nullable', 'in:'.implode(',', self::COLOURS)]]);
        $row = CollectionItem::where('user_id', $request->user()->id)->whereKey($item)->firstOrFail();
        $row->forceFill(['condition' => $input['condition'], 'spine_colour' => $input['colour']])->save();

        return $this->json(['condition' => $row->condition, 'colour' => $row->spine_colour]);
    }

    private function edition(Release $release): array
    {
        return ['mbid' => $release->musicbrainz_id, 'title' => $release->title, 'date' => $release->release_date, 'country' => $release->country, 'formats' => $release->media->pluck('format')->filter()->unique()->values()];
    }

    public function editions(Request $request): JsonResponse
    {
        $input = $request->validate(['q' => ['nullable', 'string', 'max:120'], 'saved' => ['sometimes', 'in:0,1'], 'edition' => ['nullable', 'uuid']]);
        $saved = DB::table('edition_wishlist_entries')->where('user_id', $request->user()->id)->select('release_id');
        $query = Release::with(['album.artists', 'album.genres', 'media']);
        if (($input['saved'] ?? '0') === '1') {
            $query->whereIn('id', clone $saved);
        } elseif (! empty($input['edition'])) {
            $query->where('musicbrainz_id', $input['edition']);
        } else {
            $term = trim($input['q'] ?? '');
            if ($term === '') {
                return $this->json(['items' => [], 'total' => 0, 'next_offset' => null]);
            }
            $query->where(fn ($q) => $q->whereRaw("lower(title) LIKE ? ESCAPE '!'", [$this->literal($term)])->orWhereHas('album.artists', fn ($artist) => $artist->whereRaw("lower(artists.name) LIKE ? ESCAPE '!'", [$this->literal($term)])));
        }
        $query->addSelect(['saved_id' => (clone $saved)->whereColumn('release_id', 'releases.id')])->orderBy('title')->orderBy('id');

        return $this->json($this->page($query, $this->offset($request), fn (Release $release) => ['album' => new AlbumResource($release->album), 'edition' => $this->edition($release), 'saved' => $release->saved_id !== null]));
    }

    public function saveEdition(Request $request, string $mbid, CatalogueService $catalogue): JsonResponse
    {
        return $this->resolve(function () use ($request, $mbid, $catalogue) {
            $release = Release::where('musicbrainz_id', $mbid)->first();
            // Only an explicit save can import an edition. Reads and deletes stay local.
            if ($request->isMethod('DELETE')) {
                if ($release) {
                    DB::table('edition_wishlist_entries')->where(['user_id' => $request->user()->id, 'release_id' => $release->id])->delete();
                }
            } else {
                $release ??= $catalogue->release($mbid);
                DB::table('edition_wishlist_entries')->insertOrIgnore(['user_id' => $request->user()->id, 'release_id' => $release->id, 'created_at' => now(), 'updated_at' => now()]);
            }

            return $this->json(['saved' => ! $request->isMethod('DELETE')]);
        }, true);
    }

    private function monthlyLeaders($query)
    {
        $ranked = DB::query()->fromSub($query, 'monthly')->selectRaw('month, label, ROW_NUMBER() OVER (PARTITION BY month ORDER BY count DESC, label ASC) AS rank');

        return DB::query()->fromSub($ranked, 'ranked')->where('rank', 1)->pluck('label', 'month');
    }

    public static function listeningDecades($events)
    {
        return (clone $events)->join('albums as a', 'a.id', '=', 'e.album_id')
            ->whereRaw("a.first_release_date ~ '^[0-9]{4}'")
            ->selectRaw("left(a.first_release_date, 3) || '0' as label, count(*) as count")
            ->groupBy('label')->orderBy('label')->get();
    }

    public function ratedAlbums(Request $request): JsonResponse
    {
        $input = $request->validate([
            'kind' => 'required|in:genre,decade',
            'value' => ['bail', 'required', 'string', 'max:255', function ($attribute, $value, $fail) use ($request) {
                if ($request->input('kind') === 'decade' && ! preg_match('/^[0-9]{3}0$/D', $value)) {
                    $fail('Choose a valid release decade.');
                }
            }],
            'year' => 'sometimes|integer|min:1900|max:'.now('UTC')->year,
        ]);
        $user = $request->user()->id;
        $query = Album::query()->select('albums.*', 'rating.score as archive_score')
            ->leftJoin('album_ratings as rating', fn ($join) => $join
                ->on('rating.album_id', '=', 'albums.id')->where('rating.user_id', $user))
            ->with(['artists', 'genres']);

        $listens = DB::table('listening_events as e')->selectRaw('count(*)')
            ->whereColumn('e.album_id', 'albums.id')->where('e.user_id', $user);

        if ($input['kind'] === 'genre') {
            $query->whereExists(fn ($q) => $q->from('album_genres as ag')
                ->join('genres as g', 'g.id', '=', 'ag.genre_id')
                ->whereColumn('ag.album_id', 'albums.id')->where('g.name', $input['value']));
        } else {
            $query->whereRaw("albums.first_release_date ~ '^[0-9]{4}' and left(albums.first_release_date, 3) || '0' = ?", [$input['value']]);
        }

        if (isset($input['year'])) {
            $start = Carbon::create((int) $input['year'], 1, 1, 0, 0, 0, 'UTC');
            $listens->where('e.listened_at', '>=', $start->toIso8601String())
                ->where('e.listened_at', '<', $start->copy()->addYear()->toIso8601String());
            $query->where(clone $listens, '>', 0);
        } else {
            $query->where(fn ($scope) => $scope->whereNotNull('rating.score')->orWhere(clone $listens, '>', 0));
        }

        return $this->json($this->page(
            $query->selectSub($listens, 'archive_listens')
                ->orderByRaw('rating.score DESC NULLS LAST')->orderByDesc('archive_listens')
                ->orderBy('albums.title')->orderBy('albums.id'),
            $this->offset($request),
            fn (Album $album) => [
                'album' => new AlbumResource($album),
                'score' => $album->archive_score === null ? null : (int) $album->archive_score,
                'listens' => (int) $album->archive_listens,
            ],
        ));
    }

    public function dna(Request $request): JsonResponse
    {
        $id = $request->user()->id;
        $events = DB::table('listening_events as e')->where('e.user_id', $id);
        $artists = (clone $events)->join('album_artists as aa', 'aa.album_id', '=', 'e.album_id')->join('artists as ar', 'ar.id', '=', 'aa.artist_id')->groupBy('ar.id', 'ar.name', 'ar.musicbrainz_id')->selectRaw('ar.name as label, ar.musicbrainz_id as mbid, count(distinct e.id) as count')->orderByDesc('count')->orderBy('ar.id')->limit(10)->get();
        $genres = (clone $events)->join('album_genres as ag', 'ag.album_id', '=', 'e.album_id')->join('genres as g', 'g.id', '=', 'ag.genre_id')->groupBy('g.id', 'g.name')->selectRaw('g.name as label, count(distinct e.id) as count')->orderByDesc('count')->orderBy('g.id')->limit(10)->get();
        $start = now('UTC')->startOfMonth()->subMonths(11);
        $months = (clone $events)->where('e.listened_at', '>=', $start)->selectRaw("to_char(e.listened_at AT TIME ZONE 'UTC', 'YYYY-MM') as label, count(*) as count")->groupBy('label')->pluck('count', 'label');
        $monthExpr = "to_char(e.listened_at AT TIME ZONE 'UTC', 'YYYY-MM')";
        $monthlyArtists = (clone $events)->where('e.listened_at', '>=', $start)->join('album_artists as aa', 'aa.album_id', '=', 'e.album_id')->join('artists as ar', 'ar.id', '=', 'aa.artist_id')->selectRaw("$monthExpr AS month, ar.name AS label, count(distinct e.id) AS count")->groupByRaw("$monthExpr, ar.id, ar.name");
        $monthlyGenres = (clone $events)->where('e.listened_at', '>=', $start)->join('album_genres as ag', 'ag.album_id', '=', 'e.album_id')->join('genres as g', 'g.id', '=', 'ag.genre_id')->selectRaw("$monthExpr AS month, g.name AS label, count(distinct e.id) AS count")->groupByRaw("$monthExpr, g.id, g.name");
        $topArtists = $this->monthlyLeaders($monthlyArtists);
        $topGenres = $this->monthlyLeaders($monthlyGenres);
        $trend = [];
        for ($i = 0; $i < 12; $i++) {
            $label = $start->copy()->addMonths($i)->format('Y-m');
            $trend[] = ['label' => $label, 'count' => (int) ($months[$label] ?? 0), 'top_artist' => $topArtists[$label] ?? null, 'top_genre' => $topGenres[$label] ?? null];
        }
        $ratings = DB::table('album_ratings')->where('user_id', $id);
        $scores = (clone $ratings)->selectRaw('score as label, count(*) as count')->groupBy('score')->orderBy('score')->get();

        return $this->json(['listens' => (clone $events)->count(), 'albums' => (clone $events)->distinct()->count('album_id'), 'rated' => (clone $ratings)->count(), 'average_rating' => (clone $ratings)->avg('score'), 'artists' => $this->counts($artists), 'genres' => $this->counts($genres), 'decades' => self::listeningDecades($events), 'trend' => $trend, 'scores' => $this->counts($scores), 'genre_covered_listens' => (clone $events)->whereIn('e.album_id', DB::table('album_genres')->select('album_id'))->count()]);
    }
}
