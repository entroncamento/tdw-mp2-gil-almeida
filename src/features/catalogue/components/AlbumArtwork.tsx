import { MissingArtwork } from "../../../components/content-states";
import type { Album } from "../../../data/albums";

export function AlbumArtwork({ album }: { album: Album }) {
  if (!album.artwork) {
    return <MissingArtwork albumTitle={album.title} catalogue={album.catalogue} />;
  }

  return (
    <div
      className={`artwork artwork-${album.artwork}`}
      role="img"
      aria-label={`Artwork for ${album.title} by ${album.artist}`}
    >
      {album.artwork === "orbit" && <span className="orbit-disc" />}
      {album.artwork === "field" && <span className="field-type">ML</span>}
      {album.artwork === "blueprint" && <span className="blueprint-type">HORIZON</span>}
      {album.artwork === "blocks" && <span className="blocks-type">LP 02</span>}
      {album.artwork === "sun" && <span className="sun-disc" />}
      {album.artwork === "type" && (
        <span className="type-cover">
          NO
          <br />
          FIXED
          <br />
          POINT
        </span>
      )}
      {album.artwork === "portrait" && <span className="portrait-shape" />}
      {album.artwork === "waves" && <span className="waves-label">SEVEN WAVES</span>}
      {album.artwork === "green" && <span className="green-mark">N</span>}
      {album.artwork === "paper" && <span className="paper-title">Tender Forms</span>}
    </div>
  );
}
