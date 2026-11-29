import { Link } from "react-router-dom";
import { useState } from "react";
import { albumDetails, albums } from "../data/albums";
import type { Album, AlbumDetails } from "../types/album";
import { isLibraryReturnPath, type AlbumReturnPath } from "../types/navigation";
import { AlbumArtwork } from "../features/catalogue/components/AlbumArtwork";
import { MetadataList } from "../features/albums/components/MetadataList";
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
          <Link to={returnTo}>
            {backLabel}
          </Link>
          <span aria-hidden="true">/</span>
          <span>Albums</span>
          <span aria-hidden="true">/</span>
          <span aria-current="page">{album.catalogue ? `ROT—${album.catalogue}` : album.title}</span>
        </nav>

        <article className="detail-layout">
          <div className="detail-artwork">
            <AlbumArtwork album={album} size={500} priority />
          </div>
          <div className="detail-content">
            <header className="detail-header">
              <p className="eyebrow">ALBUM / {remoteDetails ? "MUSICBRAINZ" : `ROT—${album.catalogue}`}</p>
              <h1>{album.title}</h1>
              <p className="detail-artist">{album.artist}</p>
            </header>
            <MetadataList album={album} details={details} />
            {!remoteDetails && <button
              className="queue-button"
              type="button"
              onClick={() => setQueued((current) => !current)}
              aria-pressed={queued}
            >
              {queued ? "Added to listening queue" : "Add to listening queue"}
              <span aria-hidden="true">{queued ? "Added" : "+"}</span>
            </button>}
            {remoteDetails && <p className="intro-copy">Personal library integration is not available for live albums yet.</p>}
            {remoteDetails ? <section className="tracklist-section"><div className="detail-section-heading"><h2>Tracklist</h2></div><p className="tracklist-unavailable">Edition-specific tracklists are not loaded in this version.</p></section> : <Tracklist details={details} />}
          </div>
        </article>

        <RelatedReleases details={details} returnTo={returnTo} />
      </div>
    </main>
  );
}
