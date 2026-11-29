import { Link, useLocation } from "react-router-dom";
import { libraryReturnPath } from "../../../types/navigation";
import type { Album } from "../../../types/album";
import type { LibraryEntry } from "../../../types/library";
import { AlbumArtwork } from "../../catalogue/components/AlbumArtwork";

export function LibraryRow({
  entry,
  album,
}: {
  entry: LibraryEntry;
  album: Album;
}) {
  const { search } = useLocation();
  const returnTo = libraryReturnPath(search);
  const dateLabel = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(`${entry.dateAdded}T12:00:00`));

  return (
    <li className="library-row">
      <Link
        className="library-artwork"
        to={`/albums/${album.id}`} state={{ returnTo }}
        aria-label={`View ${album.title} by ${album.artist}`}
      >
        <AlbumArtwork album={album} />
      </Link>
      <div className="library-album">
        <h2>
          <Link to={`/albums/${album.id}`} state={{ returnTo }}>
            {album.title}
          </Link>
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
      <Link
        className="library-open"
        to={`/albums/${album.id}`} state={{ returnTo }}
        aria-label={`Open ${album.title}`}
      >
        View
      </Link>
    </li>
  );
}
