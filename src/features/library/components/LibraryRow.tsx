import type { Album } from "../../../types/album";
import type { LibraryEntry } from "../../../types/library";
import { AlbumArtwork } from "../../catalogue/components/AlbumArtwork";

export function LibraryRow({
  entry,
  album,
  onOpen,
}: {
  entry: LibraryEntry;
  album: Album;
  onOpen: (album: Album) => void;
}) {
  const dateLabel = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(`${entry.dateAdded}T12:00:00`));

  return (
    <li className="library-row">
      <a
        className="library-artwork"
        href={`#album-${album.id}`}
        onClick={() => onOpen(album)}
        aria-label={`View ${album.title} by ${album.artist}`}
      >
        <AlbumArtwork album={album} />
      </a>
      <div className="library-album">
        <h2>
          <a href={`#album-${album.id}`} onClick={() => onOpen(album)}>
            {album.title}
          </a>
        </h2>
        <p>{album.artist}</p>
        {entry.view === "To Listen" && (
          <span className="source-label">
            {entry.source === "friend" ? `Recommended by ${entry.recommendedBy}` : "Saved by you"}
          </span>
        )}
      </div>
      <time className="library-date" dateTime={entry.dateAdded}>
        <span>Date added</span>
        {dateLabel}
      </time>
      <p className="library-status">
        <span>Status</span>
        {entry.status}
      </p>
      <a
        className="library-open"
        href={`#album-${album.id}`}
        onClick={() => onOpen(album)}
        aria-label={`Open ${album.title}`}
      >
        View
      </a>
    </li>
  );
}
