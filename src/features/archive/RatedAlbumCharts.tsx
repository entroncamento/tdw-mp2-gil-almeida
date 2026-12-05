import { useEffect, useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { AlbumArtwork } from "../catalogue/components/AlbumArtwork";
import { retrySeconds } from "../catalogue/motion/retrySeconds";
import { json, LibraryError, privateRead, privateWrite } from "../library/libraryApi";
import { getRatedAlbums, type Count } from "./archiveApi";

type Kind = "genre" | "decade";

type CommunityAlbum = { mbid: string; title: string; artist: string; year: number | null; score: number; votes: number };

type Recommendation = { mbid: string; title: string; artist: string; year: number | null; genres: string[]; genre_match: "confirmed" | "unknown" | null; reason?: string };
type ArchiveResults<T> = {
  albums: T[];
  status: "complete" | "partial";
  reason?: "deadline_exceeded" | "upstream_unavailable";
  retry_after?: number;
};

function ArchiveRetryNotice({ message, updatedAt, retryAfter, fetching, onRetry }: {
  message: string;
  updatedAt: number;
  retryAfter?: number;
  fetching: boolean;
  onRetry: () => void;
}) {
  const [now, setNow] = useState(Date.now);
  const seconds = retrySeconds(updatedAt, (retryAfter ?? 0) * 1000, Math.max(now, updatedAt));
  useEffect(() => {
    if (!seconds) return;
    const timer = window.setTimeout(() => setNow(Date.now()), 1000);
    return () => window.clearTimeout(timer);
  }, [now, seconds]);

  return <p role="status" className="archive-muted">{message}{" "}
    <button type="button" disabled={fetching || seconds > 0} onClick={onRetry}>
      {seconds > 0 ? `Retry in ${seconds}s` : "Retry"}
    </button>
  </p>;
}

function partialMessage(reason: string | undefined) {
  return reason === "deadline_exceeded"
    ? "The search reached its time limit."
    : "A provider temporarily prevented the search from finishing.";
}

function retryAllowed(error: Error | null, updatedAt: number) {
  const hint = error instanceof LibraryError ? error.retryAfterSeconds : undefined;
  return retrySeconds(updatedAt, (hint ?? 0) * 1000, Date.now()) === 0;
}

function RecommendedAlbums({ user, selection, year }: { user: number; selection: { kind: Kind; value: string }; year?: number }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const privacyId = useId();
  const result = useQuery({
    queryKey: ["library", user, "archive", "recommendations", selection],
    queryFn: async ({ signal }) => {
      const response = await json(await privateWrite(user, "/api/v1/archive/recommended-albums", "POST", selection, signal)) as {
        data: ArchiveResults<Recommendation> & { source: "groq" | "catalogue" | "mixed"; target: number };
      };
      return response.data;
    },
    enabled: false,
    retry: false,
  });

  function fetchRecommendations() {
    const now = Date.now();
    const partialHint = result.data?.status === "partial" ? result.data.retry_after : undefined;
    if (retryAllowed(result.error, result.errorUpdatedAt)
      && retrySeconds(result.dataUpdatedAt, (partialHint ?? 0) * 1000, now) === 0) {
      void result.refetch({ cancelRefetch: false });
    }
  }

  const source = result.data?.source;
  const error = result.error instanceof LibraryError ? result.error : null;
  const sourceLabel = {
    groq: "Suggested by Groq and matched to MusicBrainz.",
    catalogue: "Selected from the catalogue by category, with MusicBrainz matches when available.",
    mixed: "Groq suggestions matched to MusicBrainz, plus additional catalogue picks.",
  };

  return <section>
    <h4>Recommended for you</h4>
    <p id={privacyId} className="archive-muted">
      When you show recommendations, SPINE sends Groq the selected genre or decade and the title and artist of up to five of your highest-rated albums.
      {year !== undefined && " Favorites come from your full rating history, including when you view the Yearbook."}
    </p>
    <button type="button" aria-expanded={open} aria-controls={panelId} aria-describedby={privacyId} onClick={() => {
      setOpen(!open);
      if (!open) fetchRecommendations();
    }}>
      {open ? "Hide recommendations" : "Show recommendations"}
    </button>
    <div id={panelId} hidden={!open}>
      {open && <>
        {result.isPending && <p role="status">Finding albums for you…</p>}
        {result.isError && <ArchiveRetryNotice
          message={error?.status === 503 ? partialMessage(error.code) : "Could not load recommendations."}
          updatedAt={result.errorUpdatedAt} retryAfter={error?.retryAfterSeconds}
          fetching={result.isFetching} onRetry={fetchRecommendations} />}
        {!result.isError && result.data?.status === "partial" && <ArchiveRetryNotice
          message={`Showing ${result.data.albums.length} of ${result.data.target} recommendations. ${partialMessage(result.data.reason)}`}
          updatedAt={result.dataUpdatedAt} retryAfter={result.data.retry_after}
          fetching={result.isFetching} onRetry={fetchRecommendations} />}
        {result.data && (result.data.albums.length ? <>
          <p className="archive-muted">{source && sourceLabel[source]}</p>
          {result.data.status !== "partial" && result.data.albums.length < result.data.target && <p className="archive-muted">Showing {result.data.albums.length} of {result.data.target} recommendations. No further eligible albums were available.</p>}
          <div className="archive-record-grid">
            {result.data.albums.map(({ mbid, title, artist, year, genres, genre_match, reason }) => (
              <article key={mbid} className="archive-record">
                <Link className="archive-art" to={`/albums/${mbid}`} aria-label={`Open ${title}`}>
                  <AlbumArtwork album={{ id: mbid, title, artist, year, catalogue: "" }}/>
                </Link>
                <h3><Link to={`/albums/${mbid}`}>{title}</Link></h3>
                <p>{artist}{year && ` · ${year}`}</p>
                {genre_match && <p className="archive-muted">{genre_match === "confirmed" ? "Genre confirmed" : "Genre unconfirmed"}</p>}
                {(reason || genres.length > 0) && <p>{reason ?? genres.slice(0, 3).join(" · ")}</p>}
              </article>
            ))}
          </div>
        </> : result.data.status !== "partial" && <p>No new albums found in this category.</p>)}
      </>}
    </div>
  </section>;
}

export function RatedAlbumCharts({ user, year, genres, decades }: {
  user: number;
  year?: number;
  genres: Count[];
  decades: Count[];
}) {
  const [selection, setSelection] = useState<{ kind: Kind; value: string }>();
  const [offset, setOffset] = useState(0);
  const [showCommunity, setShowCommunity] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const resultsId = useId();
  const result = useQuery({
    queryKey: ["library", user, "archive", "rated-albums", year, selection, offset],
    queryFn: selection ? ({ signal }) => getRatedAlbums(user, selection.kind, selection.value, offset, year, signal) : undefined,
    enabled: Boolean(selection),
    retry: false,
  });

  const community = useQuery({
    queryKey: ["library", user, "archive", "community-chart", selection],
    queryFn: selection ? async ({ signal }) => {
      const query = new URLSearchParams(selection);
      const response = await privateRead(user, `/api/v1/archive/discover-albums?${query}`, signal) as {
        data: ArchiveResults<CommunityAlbum>;
      };
      return response.data;
    } : undefined,
    enabled: (query) => Boolean(selection && showCommunity) && retryAllowed(query.state.error, query.state.errorUpdatedAt),
    retry: false,
    staleTime: (query) => query.state.data?.status === "partial"
      ? (query.state.data.retry_after ?? 0) * 1000
      : 60 * 60 * 1000,
  });
  const communityError = community.error instanceof LibraryError ? community.error : null;

  function select(kind: Kind, value: string) {
    setSelection({ kind, value });
    setOffset(0);
    setShowCommunity(false);
    heading.current?.focus();
  }

  function chart(title: string, kind: Kind, rows: Count[]) {
    const max = rows.reduce((highest, row) => Math.max(highest, Number(row.count)), 1);

    return <section className="archive-bars">
      <h3>{title}</h3>
      {rows.length ? rows.map(row => {
        const value = String(row.label);
        return <button key={value} type="button" className="archive-bar-row"
          aria-pressed={selection?.kind === kind && selection.value === value}
          aria-controls={resultsId} onClick={() => select(kind, value)}>
          <span>{kind === "decade" ? `${value}s` : value}</span>
          <meter min={0} max={max} value={Number(row.count)} aria-hidden="true"/>
          <strong>{row.count}</strong>
        </button>;
      }) : <p>No data yet.</p>}
    </section>;
  }

  const category = selection?.kind === "decade" ? `${selection.value}s` : selection?.value;
  return <>
    <div className="archive-insights">
      {chart("Genres / album listens", "genre", genres)}
      {chart("Release decades / album listens", "decade", decades)}
    </div>
    <section id={resultsId} aria-labelledby={`${resultsId}-heading`}>
      <h3 id={`${resultsId}-heading`} ref={heading} tabIndex={-1} className="archive-collection-results">
        {category ? `Albums · ${category}` : "Albums by genre or decade"}
      </h3>
      {selection ? <>
        {year !== undefined && <p className="archive-muted">Albums logged in {year}, ranked by your ratings and listening activity.</p>}
        {result.isPending && <p role="status">Loading albums…</p>}
        {result.isError && <p role="alert">{result.error.message} <button type="button" onClick={() => void result.refetch()}>Retry</button></p>}
        {result.data && (result.data.total ? <>
          <ul className="archive-rated-albums">
            {result.data.items.map(({ album, score, listens }) => <li key={album.id}>
              <span><Link to={`/albums/${album.id}`}>{album.title}</Link> · {album.artist}</span>
              <strong>{score == null ? `${listens} ${listens === 1 ? "listen" : "listens"}` : `${score}/10`}</strong>
            </li>)}
          </ul>
          {(offset > 0 || result.data.next_offset !== null) && <div className="archive-pager">
            <button type="button" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - 24))}>Previous</button>
            <span>{offset + 1}–{offset + result.data.items.length} / {result.data.total}</span>
            <button type="button" disabled={result.data.next_offset === null} onClick={() => setOffset(result.data.next_offset ?? offset)}>Next</button>
          </div>}
        </> : <p role="status">No albums logged or rated in this category.</p>)}
        <RecommendedAlbums key={`${selection.kind}:${selection.value}`} user={user} selection={selection} year={year}/>
        <button type="button" aria-expanded={showCommunity} aria-controls={`${resultsId}-community`} onClick={() => setShowCommunity(open => !open)}>
          {showCommunity ? "Hide community ranking" : "Show community ranking"}
        </button>
        <section id={`${resultsId}-community`} hidden={!showCommunity}>
          {showCommunity && <>
            <h4>Highest-rated matches · {category}</h4>
            <p className="archive-muted">MusicBrainz community ratings. Ranked within the matching albums checked, with at least 3 votes per album.</p>
            {community.isPending && <p role="status">Checking album ratings…</p>}
            {community.isError && <ArchiveRetryNotice
              message={communityError?.status === 503 ? partialMessage(communityError.code) : "Could not load the ranking."}
              updatedAt={community.errorUpdatedAt} retryAfter={communityError?.retryAfterSeconds}
              fetching={community.isFetching} onRetry={() => void community.refetch()} />}
            {!community.isError && community.data?.status === "partial" && <ArchiveRetryNotice
              message={`Showing the albums ranked so far. ${partialMessage(community.data.reason)}`}
              updatedAt={community.dataUpdatedAt} retryAfter={community.data.retry_after}
              fetching={community.isFetching} onRetry={() => void community.refetch()} />}
            {community.data && (community.data.albums.length ? <ol className="archive-rated-albums">
              {community.data.albums.map(album => (
                <li key={album.mbid}>
                  <span><Link to={`/albums/${album.mbid}`}>{album.title}</Link>{album.artist && ` · ${album.artist}`}{album.year && ` · ${album.year}`}</span>
                  <strong>{album.score.toFixed(1)}/5 · {album.votes} votes</strong>
                </li>
              ))}
            </ol> : community.data.status !== "partial" && <p>No matching albums had enough votes to rank.</p>)}
          </>}
        </section>
      </> : <p className="archive-muted">Choose a genre or decade to see your rated and logged albums.</p>}
    </section>
  </>;
}
