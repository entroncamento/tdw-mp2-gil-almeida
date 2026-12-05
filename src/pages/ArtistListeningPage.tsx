import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { RequestErrorState } from "../components/content-states";
import { useAuth } from "../features/auth/AuthProvider";
import { AlbumArtwork } from "../features/catalogue/components/AlbumArtwork";
import {
  artistHistoryPeriods, getArtistListeningHistory, type ArtistHistory, type ArtistHistoryPeriod,
} from "../features/catalogue/services/artistListening";
import { getArtist } from "../features/catalogue/services/musicbrainz";
import { isMusicBrainzId } from "../utils/musicbrainzId";

type Rank = ArtistHistory["album_rows"][number];
const format = (count: number) => count.toLocaleString("en-GB");

export function ArtistListeningPage() {
  const { mbid } = useParams();
  const id = (mbid ?? "").toLowerCase();
  const user = useAuth().user;
  if (!isMusicBrainzId(id)) return <main className="shell artist-page"><h1>Artist not found</h1></main>;
  return user ? <ArtistListening key={`${user.id}:${id}`} id={id} user={user.id} /> : null;
}

function ArtistListening({ id, user }: { id: string; user: number }) {
  const [params, setParams] = useSearchParams();
  const { search, state } = useLocation();
  const value = params.get("period");
  const period = value && Object.prototype.hasOwnProperty.call(artistHistoryPeriods, value) ? value as ArtistHistoryPeriod : "all";
  const history = useQuery({
    queryKey: ["library", user, "artist-history", id, period],
    queryFn: ({ signal }) => getArtistListeningHistory(user, id, period, signal),
    staleTime: 0,
  });
  const artist = useQuery({
    queryKey: ["catalogue", "artist", id],
    queryFn: ({ signal }) => getArtist(id, signal),
    enabled: history.isSuccess && history.data.artist_name === null,
  });
  const name = history.data?.artist_name ?? artist.data?.name;
  const backPage = Number.isSafeInteger(state?.artistPage) && state.artistPage > 1 ? `?page=${state.artistPage}` : "";
  const data = history.data;
  const track = data?.track_listening;
  const returnTo = `/artists/${id}/listening${search}` as const;

  return (
    <main className="shell artist-page artist-history">
      <nav className="breadcrumbs" aria-label="Breadcrumb"><Link className="record-artist-link" to={`/artists/${id}${backPage}`}>← Back to artist</Link></nav>
      <header className="artist-history-header">
        <div><p className="eyebrow">YOUR LISTENING / ARTIST</p><h1>{name ?? "Artist listening history"}</h1></div>
        <label className="sort-control"><span>Period</span><select value={period} onChange={(event) => {
          const next = new URLSearchParams(params);
          if (event.currentTarget.value === "all") next.delete("period");
          else next.set("period", event.currentTarget.value);
          setParams(next, { state });
        }}>
          {Object.entries(artistHistoryPeriods).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
      </header>
      <div aria-busy={history.isPending}>
        {history.isPending ? <p role="status">Loading your listening history…</p>
          : history.isError ? <RequestErrorState title="Listening history unavailable" message={history.error.message} onRetry={() => void history.refetch()} />
          : data && track && <>
            <dl className="artist-history-totals">
              <div><dt>Album listens</dt><dd>{format(data.listens)}</dd></div>
              <div><dt>Distinct albums logged</dt><dd>{format(data.albums)}</dd></div>
              <div><dt>Imported scrobbles</dt><dd>{format(track.plays)}</dd></div>
              <div><dt>Distinct identified tracks</dt><dd>{format(track.tracks)}</dd></div>
              <div><dt>Albums identified from tracks</dt><dd>{format(track.albums)}</dd></div>
            </dl>
            {track.plays > 0 && <p className="artist-meta">{format(track.matched_plays)} of {format(track.plays)} scrobbles matched to a MusicBrainz recording and release group. Unmatched scrobbles count as plays only.</p>}
            {!data.listens && !track.plays && <p className="artist-meta" role="status">No listening activity in this period.</p>}
            <Timeline history={data} />
            <section className="artist-section" aria-labelledby="history-albums">
              <h2 id="history-albums">Albums</h2>
              <AlbumRanking title="By album listens" rows={data.album_rows} artist={name ?? ""} returnTo={returnTo} />
              {track.plays > 0 && <AlbumRanking title="By imported track plays" rows={track.album_rows} artist={name ?? ""} returnTo={returnTo} />}
            </section>
            <section className="artist-section" aria-labelledby="history-tracks">
              <h2 id="history-tracks">Top tracks</h2>
              {track.track_rows.length ? <ol className="artist-track-ranking">
                {track.track_rows.map(row => <li key={row.mbid ?? row.title}>
                  <span>{row.title}{!row.mbid && <small className="artist-meta"> · Unmatched</small>}</span>
                  <meter aria-hidden="true" min={0} max={track.track_rows[0].count} value={row.count} />
                  <span>{format(row.count)} {row.count === 1 ? "play" : "plays"}</span>
                </li>)}
              </ol> : <p>No imported track plays in this period.</p>}
            </section>
          </>}
      </div>
    </main>
  );
}

function AlbumRanking({ title, rows, artist, returnTo }: { title: string; rows: Rank[]; artist: string; returnTo: `/artists/${string}` }) {
  return <div className="artist-album-ranking">
    <h3>{title}</h3>
    {rows.length ? <ol>{rows.map(row => {
      const id = row.mbid;
      return <li key={id ?? row.title}>
        <AlbumArtwork album={{ id: id ?? "", title: row.title, artist, year: null, catalogue: "" }} />
        <span>{id ? <Link className="record-artist-link" to={`/albums/${id}`} state={{ returnTo }}>{row.title}</Link> : <>{row.title}<small className="artist-meta"> · Unmatched</small></>}</span>
        <strong>{format(row.count)}</strong>
      </li>;
    })}</ol> : <p>No albums in this period.</p>}
  </div>;
}

function Timeline({ history }: { history: ArtistHistory }) {
  const byDate = new Map<string, { albums: number; tracks: number }>();
  const trackCounts = new Map(history.track_listening.trend.map(row => [row.date, row.count]));
  for (const row of history.album_trend) byDate.set(row.date, { albums: row.count, tracks: trackCounts.get(row.date) ?? 0 });
  for (const row of history.track_listening.trend) if (!byDate.has(row.date)) byDate.set(row.date, { albums: 0, tracks: row.count });
  const active = [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b));
  const monthly = history.bucket === "month";
  const align = (date: string) => monthly ? `${date.slice(0, 7)}-01` : date;
  const label = (date: string) => new Date(date).toLocaleDateString("en-GB", { month: "short", year: "numeric", ...(monthly ? {} : { day: "numeric" }), timeZone: "UTC" });
  const start = history.from ?? active[0]?.[0];
  const last = align(history.through);
  const dates: string[] = [];
  if (start && active.length) {
    const cursor = new Date(align(start));
    const end = active.at(-1)?.[0] ?? last;
    for (let date = cursor.toISOString().slice(0, 10); date <= last || date <= end; date = cursor.toISOString().slice(0, 10)) {
      dates.push(date);
      if (monthly) cursor.setUTCMonth(cursor.getUTCMonth() + 1);
      else cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
  }
  const max = active.reduce((highest, [, value]) => Math.max(highest, value.albums, value.tracks), 1);
  const points = (key: "albums" | "tracks") => dates.map((date, index) => {
    const x = dates.length === 1 ? 300 : 6 + 588 * index / (dates.length - 1);
    return `${x},${126 - 120 * ((byDate.get(date)?.[key] ?? 0) / max)}`;
  }).join(" ");

  return <section className="artist-section artist-timeline" aria-labelledby="history-timeline">
    <h2 id="history-timeline">Listening over time</h2>
    {dates.length ? <>
      <p className="artist-meta"><span className="artist-chart-albums">●</span> Album listens <span className="artist-chart-tracks">●</span> Scrobbles · {monthly ? "Monthly" : "Daily"} · UTC</p>
      <svg viewBox="0 0 600 132" className="artist-history-chart" role="img" aria-label="Album listens and scrobbles over time. Exact numbers are available below.">
        <path d="M6 126H594" stroke="var(--border-light)" />
        {(["albums", "tracks"] as const).map(key => dates.length === 1
          ? <circle key={key} className={`artist-chart-${key}`} cx="300" cy={Number(points(key).split(",")[1])} r={key === "albums" ? 6 : 3} fill="currentColor" />
          : <polyline key={key} className={`artist-chart-${key}`} points={points(key)} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />)}
      </svg>
      <div className="artist-chart-axis artist-meta"><span>{label(dates[0])}</span><span>{label(dates[dates.length - 1])}</span></div>
      <details>
        <summary>View counts by period</summary>
        <table><thead><tr><th scope="col">Date</th><th scope="col">Album listens</th><th scope="col">Scrobbles</th></tr></thead>
          <tbody>{active.map(([date, value]) => <tr key={date}><th scope="row">{label(date)}</th><td>{format(value.albums)}</td><td>{format(value.tracks)}</td></tr>)}</tbody>
        </table>
      </details>
    </> : <p>No activity to plot in this period.</p>}
  </section>;
}
