import { authEnabled } from "../features/auth/AuthProvider";
import { AlbumActivity } from "../features/library/LibraryActions";
import { WishlistButton } from "../features/library/WishlistButton";
import { Link } from "react-router-dom";
import { useRef, useState } from "react";
import { flyRecord, isPlainNavigation } from "../features/catalogue/motion/recordTransition";
import { getCoverArtUrl } from "../features/catalogue/services/coverArt";
import { albumDetails, albums } from "../data/albums";
import type { Album, AlbumDetails, ReleaseSummary } from "../types/album";
import { isLibraryReturnPath, type AlbumReturnPath } from "../types/navigation";
import { AlbumArtwork } from "../features/catalogue/components/AlbumArtwork";
import { MetadataList } from "../features/albums/components/MetadataList";
import { AlbumEditions } from "../features/albums/components/AlbumEditions";
import { PhysicalRecordViewer } from "../features/albums/components/PhysicalRecordViewer";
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
  const artworkRef = useRef<HTMLDivElement>(null);
  const [edition, setEdition] = useState<ReleaseSummary | null>(null);
  const cdEdition = edition?.formats.length === 1 && edition.formats[0].toLowerCase() === "cd" ? edition : null;
  const [queued, setQueued] = useState(false);
  const details: AlbumDetails = remoteDetails ?? albumDetails[album.id] ?? {
    type: "Album",
    genres: [],
    relatedAlbumIds: albums
      .filter((candidate) => candidate.id !== album.id)
      .slice(0, 3)
      .map((candidate) => candidate.id),
  };

  const backLabel = isLibraryReturnPath(returnTo) ? "Library" : "Explore";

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
            {cdEdition ? <PhysicalRecordViewer key={cdEdition.id} album={album} edition={cdEdition} /> : <AlbumArtwork album={album} size={500} priority />}
          </div>
          <div className="detail-content">
            <header className="detail-header">
              <p className="eyebrow">ALBUM / {remoteDetails ? "MUSICBRAINZ" : `SPN—${album.catalogue}`}</p>
              <h1>{album.title}</h1>
              <p className="detail-artist">{album.artist}</p>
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
            {remoteDetails && (authEnabled ? <WishlistButton mbid={String(album.id)} /> : <p className="intro-copy">Personal actions require the connected account service.</p>)}
            {remoteDetails && authEnabled && <AlbumActivity mbid={String(album.id)} />}
            {remoteDetails ? <AlbumEditions groupId={String(album.id)} albumTitle={album.title} albumYear={album.year} onEditionChange={setEdition} /> : <Tracklist details={details} />}
          </div>
        </article>

        <RelatedReleases details={details} returnTo={returnTo} />
      </div>
    </main>
  );
}
