import { Link, useLocation } from "react-router-dom";
import { catalogueReturnPath, type AlbumReturnPath } from "../../../types/navigation";
import type { Album } from "../../../types/album";
import { AlbumArtwork } from "./AlbumArtwork";

export function AlbumCard({ album, returnTo }: { album: Album; returnTo?: AlbumReturnPath }) {
  const { search } = useLocation();
  const origin = returnTo ?? catalogueReturnPath(search);
  return (
    <article className="album-card">
      <Link
        to={`/albums/${album.id}`} state={{ returnTo: origin }}
        className="artwork-link"
        aria-label={`View ${album.title} by ${album.artist}`}
      >
        <AlbumArtwork album={album} />
      </Link>
      <div className="album-info">
        <h2>
          <Link to={`/albums/${album.id}`} state={{ returnTo: origin }}>
            {album.title}
          </Link>
        </h2>
        <p>{album.artist}</p>
        {album.year !== null ? <time dateTime={`${album.year}`}>{album.year}</time> : <span className="album-year-unknown" title="Year unknown" aria-label="Year unknown">—</span>}
      </div>
    </article>
  );
}
