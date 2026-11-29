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
}: {
  album: Album;
  returnTo: AlbumReturnPath;
}) {
  const [queued, setQueued] = useState(false);
  const details: AlbumDetails = albumDetails[album.id] ?? {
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
          <span aria-current="page">ROT—{album.catalogue}</span>
        </nav>

        <article className="detail-layout">
          <div className="detail-artwork">
            <AlbumArtwork album={album} />
          </div>
          <div className="detail-content">
            <header className="detail-header">
              <p className="eyebrow">ALBUM / ROT—{album.catalogue}</p>
              <h1>{album.title}</h1>
              <p className="detail-artist">{album.artist}</p>
            </header>
            <MetadataList album={album} details={details} />
            <button
              className="queue-button"
              type="button"
              onClick={() => setQueued((current) => !current)}
              aria-pressed={queued}
            >
              {queued ? "Added to listening queue" : "Add to listening queue"}
              <span aria-hidden="true">{queued ? "Added" : "+"}</span>
            </button>
            <Tracklist details={details} />
          </div>
        </article>

        <RelatedReleases details={details} returnTo={returnTo} />
      </div>
    </main>
  );
}
