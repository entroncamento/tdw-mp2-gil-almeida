import type { Album } from "../../../data/albums";
import { AlbumArtwork } from "./AlbumArtwork";

export function AlbumCard({ album, onOpen }: { album: Album; onOpen: (album: Album) => void }) {
  return (
    <article className="album-card">
      <a
        href={`#album-${album.id}`}
        className="artwork-link"
        aria-label={`View ${album.title} by ${album.artist}`}
        onClick={() => onOpen(album)}
      >
        <AlbumArtwork album={album} />
      </a>
      <div className="album-info">
        <h2>
          <a href={`#album-${album.id}`} onClick={() => onOpen(album)}>
            {album.title}
          </a>
        </h2>
        <p>{album.artist}</p>
        <time dateTime={`${album.year}`}>{album.year}</time>
      </div>
    </article>
  );
}
