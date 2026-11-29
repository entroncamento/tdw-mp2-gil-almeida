import { Link } from "react-router-dom";
import type { AlbumReturnPath } from "../../../types/navigation";
import type { Album } from "../../../types/album";
import { AlbumArtwork } from "./AlbumArtwork";

export function AlbumCard({ album, returnTo = "/" }: { album: Album; returnTo?: AlbumReturnPath }) {
  return (
    <article className="album-card">
      <Link
        to={`/albums/${album.id}`} state={{ returnTo }}
        className="artwork-link"
        aria-label={`View ${album.title} by ${album.artist}`}
      >
        <AlbumArtwork album={album} />
      </Link>
      <div className="album-info">
        <h2>
          <Link to={`/albums/${album.id}`} state={{ returnTo }}>
            {album.title}
          </Link>
        </h2>
        <p>{album.artist}</p>
        <time dateTime={`${album.year}`}>{album.year}</time>
      </div>
    </article>
  );
}
