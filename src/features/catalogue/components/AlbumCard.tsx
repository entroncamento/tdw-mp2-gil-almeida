import { useRef, useState, type ReactNode } from "react";
import { ActionDialog } from "../../../components/ui/ActionDialog";
import { useAuth } from "../../auth/AuthProvider";
import { AlbumActivity } from "../../library/LibraryActions";
import { WishlistButton } from "../../library/WishlistButton";
import { isMusicBrainzId } from "../../../utils/musicbrainzId";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { catalogueReturnPath, type AlbumReturnPath } from "../../../types/navigation";
import type { Album } from "../../../types/album";
import { AlbumArtwork } from "./AlbumArtwork";
import type { CommunityRating } from "../services/musicbrainz";
import { artistSearchHref } from "../artistSearchHref";
import { flyRecord, isPlainNavigation } from "../motion/recordTransition";

export function AlbumCard({ album, returnTo, rating, editorialSource, listeningStatus, cover }: { album: Album; returnTo?: AlbumReturnPath; rating?: CommunityRating; editorialSource?: string; listeningStatus?: "Listened" | "Track played"; cover?: ReactNode }) {
  const { search } = useLocation();
  const navigate = useNavigate();
  const auth = useAuth();
  const [quick, setQuick] = useState(false);
  const coverRef = useRef<HTMLAnchorElement>(null);
  const origin = returnTo ?? catalogueReturnPath(search);
  const discovery = String(album.id).startsWith("dz-");
  const detailPath = discovery
    ? `/discover/album?${new URLSearchParams({ title: album.title, artist: album.artist })}`
    : `/albums/${album.id}`;
  const detailState = { returnTo: origin, previewAlbum: album };
  return (
    <article className="album-card">
      <Link
        to={detailPath} state={detailState}
        className="artwork-link" ref={coverRef}
        data-record-cover={String(album.id)} data-record-side="grid"
        onClick={event => {
          if (discovery || !isPlainNavigation(event)) return;
          flyRecord(event.currentTarget, String(album.id), detailPath, 'detail');
          event.preventDefault();
          navigate(detailPath, { state: detailState });
        }}
        aria-label={`View ${album.title} by ${album.artist}`}
      >
        {cover ?? <AlbumArtwork album={album} />}
      </Link>
      <div className="album-info">
        <h2>
          <Link to={detailPath} state={detailState} onClick={event => {
            if (!discovery && isPlainNavigation(event)) flyRecord(coverRef.current, String(album.id), detailPath, 'detail');
          }}>
            {album.title}
          </Link>
        </h2>
        <p><Link className="record-artist-link" to={artistSearchHref(album.artist)} aria-label={`Find records by ${album.artist}`}>{album.artist}</Link></p>
        {rating && <small className="community-rating">{rating.value.toFixed(1)}/5 · {rating.votes.toLocaleString("en-GB")} {rating.votes === 1 ? "vote" : "votes"}</small>}
        {album.year !== null ? <time dateTime={`${album.year}`}>{album.year}</time> : <span className="album-year-unknown" title="Year unknown" aria-label="Year unknown">—</span>}
        {editorialSource && <small className="community-source">{editorialSource}</small>}
        {listeningStatus && <small className="community-source">{listeningStatus}</small>}
      </div>
      {auth.status !== "disabled" && typeof album.id === "string" && isMusicBrainzId(album.id) && <button className="quick-record" type="button" aria-label={`Quick actions for ${album.title}`} onClick={() => setQuick(true)}>Quick actions <span aria-hidden="true">＋</span></button>}
      {quick && <ActionDialog title={album.title} onClose={() => setQuick(false)}><div className="quick-album"><AlbumArtwork album={album}/><div><p>{album.artist}</p><p className="auth-note">{album.year ?? "Unknown year"}</p></div></div><WishlistButton mbid={String(album.id)} /><AlbumActivity mbid={String(album.id)} /><Link className="auth-secondary" to={detailPath} state={detailState} onClick={() => setQuick(false)}>Full record & editions →</Link></ActionDialog>}
    </article>
  );
}
