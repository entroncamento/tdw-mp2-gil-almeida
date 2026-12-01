import { useState } from "react";
import { ActionDialog } from "../../../components/ui/ActionDialog";
import { useAuth } from "../../auth/AuthProvider";
import { AlbumActivity } from "../../library/LibraryActions";
import { WishlistButton } from "../../library/WishlistButton";
import { isMusicBrainzId } from "../../../utils/musicbrainzId";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { catalogueReturnPath, type AlbumReturnPath } from "../../../types/navigation";
import type { Album } from "../../../types/album";
import { AlbumArtwork } from "./AlbumArtwork";
import { flyRecord, isPlainNavigation } from "../motion/recordTransition";

export function AlbumCard({ album, returnTo }: { album: Album; returnTo?: AlbumReturnPath }) {
  const { search } = useLocation();
  const navigate = useNavigate();
  const auth = useAuth();
  const [quick, setQuick] = useState(false);
  const origin = returnTo ?? catalogueReturnPath(search);
  const detailPath = `/albums/${album.id}`;
  const detailState = { returnTo: origin, previewAlbum: album };
  return (
    <article className="album-card">
      <Link
        to={detailPath} state={detailState}
        className="artwork-link"
        data-record-cover={String(album.id)} data-record-side="grid"
        onClick={event => {
          if (!isPlainNavigation(event)) return;
          flyRecord(event.currentTarget, String(album.id), detailPath, 'detail');
          event.preventDefault();
          navigate(detailPath, { state: detailState });
        }}
        aria-label={`View ${album.title} by ${album.artist}`}
      >
        <AlbumArtwork album={album} />
      </Link>
      <div className="album-info">
        <h2>
          <Link to={detailPath} state={detailState}>
            {album.title}
          </Link>
        </h2>
        <p>{album.artist}</p>
        {album.year !== null ? <time dateTime={`${album.year}`}>{album.year}</time> : <span className="album-year-unknown" title="Year unknown" aria-label="Year unknown">—</span>}
      </div>
      {auth.status !== "disabled" && typeof album.id === "string" && isMusicBrainzId(album.id) && <button className="quick-record" type="button" aria-label={`Quick actions for ${album.title}`} onClick={() => setQuick(true)}>Quick actions <span aria-hidden="true">＋</span></button>}
      {quick && <ActionDialog title={album.title} onClose={() => setQuick(false)}><div className="quick-album"><AlbumArtwork album={album}/><div><p>{album.artist}</p><p className="auth-note">{album.year ?? "Unknown year"}</p></div></div><WishlistButton mbid={String(album.id)} /><AlbumActivity mbid={String(album.id)} /><Link className="auth-secondary" to={detailPath} state={detailState} onClick={() => setQuick(false)}>Full record & editions →</Link></ActionDialog>}
    </article>
  );
}
