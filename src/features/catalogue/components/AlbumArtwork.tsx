import { useState } from "react";
import { getCoverArtUrl, type CoverArtSize } from "../services/coverArt";
import { isMusicBrainzId } from "../../../utils/musicbrainzId";
import { MissingArtwork } from "../../../components/content-states";
import type { Album } from "../../../types/album";

type AlbumArtworkProps = {
  album: Album;
  size?: CoverArtSize;
  priority?: boolean;
  editionId?: string;
};

function RemoteArtwork({ album, src, fallback, priority }: { album: Album; src: string; fallback: string | null; priority: boolean }) {
  const [failed, setFailed] = useState<string[]>([]);
  const visible = failed.includes(src) ? fallback : src;
  if (!visible || failed.includes(visible)) {
    return <MissingArtwork albumTitle={album.title} catalogue={album.catalogue} />;
  }

  return (
    <div className="artwork artwork-remote">
      <img
        src={visible}
        alt={`Cover of ${album.title} by ${album.artist}`}
        loading={priority ? "eager" : "lazy"}
        decoding="async"
        onError={() => setFailed(current => [...current, visible])}
      />
    </div>
  );
}

export function AlbumArtwork({ album, size = 250, priority = false, editionId }: AlbumArtworkProps) {
  if (album.discoveryCover) {
    return <RemoteArtwork album={album} src={album.discoveryCover} fallback={null} priority={priority} />;
  }
  const group = getCoverArtUrl(album.id, size);
  const src = editionId && isMusicBrainzId(editionId) ? `https://coverartarchive.org/release/${editionId}/front-${size}` : group;
  if (src) {
    return <RemoteArtwork key={`${src}:${group}`} album={album} src={src} fallback={group === src ? null : group} priority={priority} />;
  }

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
