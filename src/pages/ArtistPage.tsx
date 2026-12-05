import { useQuery } from "@tanstack/react-query";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { AlbumGridSkeleton, RequestErrorState } from "../components/content-states";
import { Pagination } from "../components/ui/Pagination";
import { authEnabled, useAuth } from "../features/auth/AuthProvider";
import { AlbumCard } from "../features/catalogue/components/AlbumCard";
import { CatalogueRequestError } from "../features/catalogue/components/CatalogueRequestError";
import { getArtistListening } from "../features/catalogue/services/artistListening";
import {
  CatalogueError, catalogueRetryDelay, getArtist, getArtistAlbums, MAX_CATALOGUE_PAGES, MUSICBRAINZ_PAGE_SIZE, shouldRetryCatalogue,
} from "../features/catalogue/services/musicbrainz";
import { isMusicBrainzId } from "../utils/musicbrainzId";

export function ArtistPage() {
  const id = (useParams().mbid ?? "").toLowerCase();
  return isMusicBrainzId(id) ? <ArtistDetails id={id} /> : <NotFoundArtist />;
}

function NotFoundArtist() {
  return <main className="shell page-intro"><h1>Artist not found</h1><Link className="text-action" to="/">Back to Explore</Link></main>;
}

function ArtistDetails({ id }: { id: string }) {
  const [params] = useSearchParams();
  const requested = Number(params.get("page") ?? 1);
  const page = Number.isSafeInteger(requested) && requested > 0 ? Math.min(requested, MAX_CATALOGUE_PAGES) : 1;
  const auth = useAuth();
  const user = auth.user?.id;
  const path = `/artists/${id}` as const;
  const pageHref = (next: number): typeof path => next === 1 ? path : `${path}?page=${next}`;
  const artist = useQuery<Awaited<ReturnType<typeof getArtist>>, Error>({
    queryKey: ["catalogue", "artist", id],
    queryFn: ({ signal }) => getArtist(id, signal),
    retry: shouldRetryCatalogue, retryDelay: catalogueRetryDelay,
  });
  const discography = useQuery<Awaited<ReturnType<typeof getArtistAlbums>>, Error>({
    queryKey: ["catalogue", "artist-albums", id, page],
    queryFn: ({ signal }) => getArtistAlbums(id, page, signal),
    enabled: artist.isSuccess,
    retry: shouldRetryCatalogue, retryDelay: catalogueRetryDelay,
  });
  const albumIds = (discography.data?.items ?? []).map(album => String(album.id));
  const listening = useQuery({
    queryKey: ["library", user, "artist-listening", id, albumIds],
    queryFn: ({ signal }) => getArtistListening(user!, id, albumIds, signal),
    enabled: auth.status === "authenticated" && user !== undefined && artist.isSuccess && !discography.isPending,
    staleTime: 0,
  });

  if (artist.isPending) return <main className="shell page-intro" aria-busy="true"><p role="status">Loading artist…</p></main>;
  if (artist.isError) {
    if (artist.error instanceof CatalogueError && artist.error.status === 404) return <NotFoundArtist />;
    return <main className="shell page-intro"><CatalogueRequestError error={artist.error} updatedAt={artist.errorUpdatedAt} fetching={artist.isFetching} onRetry={() => void artist.refetch()} /></main>;
  }

  const { name, description, genres, type, area, began, ended, wikipedia } = artist.data;
  const years = began ? (ended ? `${began}–${ended}` : `Since ${began}`) : ended;
  const facts = [type, area, years].filter(Boolean).join(" · ");
  const total = listening.data;
  const tracks = total?.trackListening;
  const historyLink = { to: `${path}/listening`, state: { artistPage: page } };
  const pageCount = Math.min(MAX_CATALOGUE_PAGES, Math.ceil((discography.data?.total ?? 0) / MUSICBRAINZ_PAGE_SIZE));
  function listeningStatus(album: string) {
    if (auth.status !== "authenticated") return undefined;
    if (total?.heard.has(album)) return "Listened";
    if (tracks?.heard.has(album)) return "Track played";
  }

  return (
    <main className="shell artist-page">
      <section aria-labelledby="artist-name">
        <p className="eyebrow">ABOUT / ARTIST</p>
        <h1 id="artist-name">{name}</h1>
        {description && <p className="intro-copy">{description}</p>}
        {facts && <p className="artist-meta">{facts}</p>}
        {genres.length > 0 && <p className="artist-meta">{genres.join(" · ")}</p>}
        <a className="text-action" href={`https://musicbrainz.org/artist/${id}`}>MusicBrainz source ↗</a>
        {wikipedia && <a className="text-action" href={wikipedia}>Biography on Wikipedia ↗</a>}
      </section>

      <section className="artist-section" aria-labelledby="artist-listening">
        <h2 id="artist-listening">Your listening</h2>
        {auth.status === "checking" ? <p role="status">Checking session…</p>
          : auth.status === "error" ? <RequestErrorState title="Account unavailable" message="Unable to check your session." onRetry={() => void auth.refresh()} />
          : auth.status !== "authenticated" ? (authEnabled
            ? <p><Link className="text-action" to="/login" state={{ returnTo: pageHref(page) }}>Sign in</Link> to see what you’ve listened to.</p>
            : <p>A connected account is required to see your listening history.</p>)
          : listening.isPending ? <p role="status">Loading your listening…</p>
          : listening.isError ? <RequestErrorState title="Listening history unavailable" message={listening.error.message} onRetry={() => void listening.refetch()} />
          : <>{total && total.listens > 0
            ? <p className="artist-listening-total"><Link className="record-artist-link" {...historyLink}>{total.listens.toLocaleString("en-GB")} {total.listens === 1 ? "listen" : "listens"} across {total.albums.toLocaleString("en-GB")} {total.albums === 1 ? "album" : "albums"}</Link></p>
            : <p>{tracks?.plays ? "No album listens logged for this artist yet." : "No listens logged for this artist yet."}</p>}
          {tracks && tracks.plays > 0 && <div className="artist-track-listening">
            <p className="artist-meta">Imported track history · Last.fm</p>
            {tracks.tracks > 0 && <p className="artist-listening-total">{tracks.tracks.toLocaleString("en-GB")} distinct {tracks.tracks === 1 ? "track" : "tracks"} across {tracks.albums.toLocaleString("en-GB")} {tracks.albums === 1 ? "album" : "albums"}</p>}
            <p><Link className="record-artist-link" {...historyLink}>{tracks.plays.toLocaleString("en-GB")} track {tracks.plays === 1 ? "play" : "plays"}</Link></p>
            {tracks.matched < tracks.plays && <p className="artist-meta">{tracks.matched.toLocaleString("en-GB")} matched to MusicBrainz recordings and albums in the local catalogue.</p>}
          </div>}</>}
        {auth.status === "authenticated" && total?.listens === 0 && tracks?.plays === 0 && <p><Link className="text-action" {...historyLink}>View listening history</Link></p>}
      </section>

      <section className="artist-section" aria-labelledby="artist-discography" aria-busy={discography.isPending}>
        <h2 id="artist-discography">Discography</h2>
        {discography.isPending ? <AlbumGridSkeleton />
          : discography.isError ? <CatalogueRequestError error={discography.error} updatedAt={discography.errorUpdatedAt} fetching={discography.isFetching} onRetry={() => void discography.refetch()} />
          : discography.data.items.length ? <div className="album-grid">
            {discography.data.items.map(album => <AlbumCard key={album.id} album={album} returnTo={pageHref(page)} listeningStatus={listeningStatus(String(album.id))} />)}
          </div> : <p>{page > 1 ? "No albums on this page." : "No albums listed in MusicBrainz."}</p>}
        <Pagination currentPage={page} pageCount={pageCount} pageHref={pageHref} />
      </section>
    </main>
  );
}
