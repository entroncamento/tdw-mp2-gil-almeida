import { authEnabled } from "../features/auth/AuthProvider";
import { SocialComments } from "../features/library/SocialComments";
import { AlbumActivity } from "../features/library/LibraryActions";
import { WishlistButton } from "../features/library/WishlistButton";
import { Link, useLocation } from "react-router-dom";
import { Fragment, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { flyRecord, isPlainNavigation } from "../features/catalogue/motion/recordTransition";
import { isMusicBrainzId } from "../utils/musicbrainzId";
import { getCoverArtUrl } from "../features/catalogue/services/coverArt";
import { editionArtworkQuery } from "../features/catalogue/services/editionArtwork";
import { albumReleasesQuery } from "../features/catalogue/hooks/useCatalogueQueries";
import { albumDetails, albums } from "../data/albums";
import type { Album, AlbumDetails, ReleaseSummary } from "../types/album";
import { isLibraryReturnPath, type AlbumReturnPath } from "../types/navigation";
import { AlbumArtwork } from "../features/catalogue/components/AlbumArtwork";
import { artistSearchHref } from "../features/catalogue/artistSearchHref";
import { MetadataList } from "../features/albums/components/MetadataList";
import { AlbumEditions } from "../features/albums/components/AlbumEditions";
import { PhysicalRecordViewer } from "../features/albums/components/PhysicalRecordViewer";
import { findPhysicalEdition, resolvePhysicalEdition } from "../features/albums/physicalEdition";
import { Tracklist } from "../features/albums/components/Tracklist";
import { RelatedReleases } from "../features/albums/components/RelatedReleases";

export function AlbumDetailPage({
  album,
  returnTo,
  remoteDetails,
}: {
  album: Album;
  returnTo: AlbumReturnPath;
  remoteDetails?: AlbumDetails;
}) {
  const { state, search } = useLocation();
  const requestedEdition = new URLSearchParams(search).get('edition');
  const initialEdition = requestedEdition && isMusicBrainzId(requestedEdition) ? requestedEdition : isLibraryReturnPath(returnTo) && typeof state?.collectionEdition === "string" && isMusicBrainzId(state.collectionEdition) ? state.collectionEdition : undefined;
  const artworkRef = useRef<HTMLDivElement>(null);
  const [edition, setEdition] = useState<ReleaseSummary | null>(null);
  const [manualEdition, setManualEdition] = useState<ReleaseSummary | null>(null);
  const client = useQueryClient();
  const groupId = String(album.id);
  const physicalEditionKey = ["catalogue", "physical-edition", groupId] as const;
  const physicalEdition = useQuery({
    queryKey: physicalEditionKey,
    enabled: Boolean(remoteDetails) && !manualEdition,
    queryFn: ({ signal }) => findPhysicalEdition(
      offset => client.fetchQuery({ ...albumReleasesQuery(groupId, offset), retry: false }),
      id => client.fetchQuery(editionArtworkQuery(id)),
      signal,
    ),
    staleTime: 30 * 60 * 1000,
    retry: false,
  });
  const viewerEdition = resolvePhysicalEdition(manualEdition ?? (requestedEdition === edition?.id ? edition : null), physicalEdition.data ?? null, edition);
  const [queued, setQueued] = useState(false);

  function choosePhysicalEdition(selected: ReleaseSummary) {
    setManualEdition(selected);
    // Shared page and manifest requests can finish and populate their own caches.
    void client.cancelQueries({ queryKey: physicalEditionKey, exact: true });
  }
  const details: AlbumDetails = remoteDetails ?? albumDetails[album.id] ?? {
    type: "Album",
    genres: [],
    relatedAlbumIds: albums
      .filter((candidate) => candidate.id !== album.id)
      .slice(0, 3)
      .map((candidate) => candidate.id),
  };

  const backLabel = isLibraryReturnPath(returnTo) ? "Library" : returnTo.startsWith("/profile") ? "Profile" : returnTo.startsWith("/artists/") ? "Artist" : returnTo.startsWith("/archive") ? "Archive" : "Explore";

  return (
    <main className="album-detail">
      <div className="shell">
        <nav className="breadcrumbs" aria-label="Breadcrumb">
          <Link to={returnTo} state={{ focusAlbum: String(album.id) }} onClick={event => {
            if (!isPlainNavigation(event)) return;
            const element = artworkRef.current?.querySelector<HTMLElement>('.physical-stage, .artwork');
            // Return with the representative cover, rather than a WebGL screenshot.
            flyRecord(element ?? null, String(album.id), returnTo, 'grid', getCoverArtUrl(album.id));
          }}>
            ← Back to {backLabel}
          </Link>
          <span aria-hidden="true">/</span>
          <span>Albums</span>
          <span aria-hidden="true">/</span>
          <span aria-current="page">{album.catalogue ? `SPN—${album.catalogue}` : album.title}</span>
        </nav>

        <article className="detail-layout">
          <div className="detail-artwork" ref={artworkRef} data-record-cover={String(album.id)} data-record-side="detail">
            {viewerEdition ? <PhysicalRecordViewer album={album} edition={viewerEdition} albumDetail /> : <AlbumArtwork album={album} size={500} priority />}
            {!manualEdition && physicalEdition.isFetching && <p className="physical-notice" role="status">Checking editions for 3D scans…</p>}
          </div>
          <div className="detail-content">
            <header className="detail-header">
              <p className="eyebrow">ALBUM / {remoteDetails ? "MUSICBRAINZ" : `SPN—${album.catalogue}`}</p>
              <h1>{album.title}</h1>
              <p className="detail-artist">{details.artistCredits?.length ? details.artistCredits.map((credit, index) => (
                <Fragment key={index}>
                  {credit.id ? <Link className="record-artist-link" to={`/artists/${credit.id}`}>{credit.name}</Link> : credit.name}
                  {credit.joinPhrase}
                </Fragment>
              )) : <Link className="record-artist-link" to={artistSearchHref(album.artist)} aria-label={`Find records by ${album.artist}`}>{album.artist}</Link>}</p>
            </header>
            <MetadataList album={album} details={details} />
            {!remoteDetails && !authEnabled && <button
              className="queue-button"
              type="button"
              onClick={() => setQueued((current) => !current)}
              aria-pressed={queued}
            >
              {queued ? "Added to listening queue" : "Add to listening queue"}
              <span aria-hidden="true">{queued ? "Added" : "+"}</span>
            </button>}
            {remoteDetails && authEnabled ? <section className="record-personal" aria-label="Your relationship with this record">
              <h2 className="record-section-label">Your record</h2>
              <WishlistButton mbid={String(album.id)} />
              <AlbumActivity mbid={String(album.id)} />
            </section> : remoteDetails && <p className="intro-copy">Personal actions require the connected account service.</p>}
            {remoteDetails ? <AlbumEditions initialEdition={initialEdition} requireMatchingEdition={requestedEdition === initialEdition} chooseEdition={state?.chooseEdition === true} groupId={groupId} albumTitle={album.title} albumYear={album.year} onEditionChange={setEdition} onManualEditionChange={choosePhysicalEdition} /> : <Tracklist details={details} />}
            {remoteDetails && authEnabled && edition && <p><Link className="auth-secondary" to={`/archive?${new URLSearchParams({ view: "collection", edition: edition.id })}#edition-wishlist`}>Open selected edition in wishlist →</Link></p>}
          </div>
        </article>

        <RelatedReleases details={details} returnTo={returnTo} />
        {remoteDetails && authEnabled && <SocialComments kind="albums" target={groupId} />}
      </div>
    </main>
  );
}
