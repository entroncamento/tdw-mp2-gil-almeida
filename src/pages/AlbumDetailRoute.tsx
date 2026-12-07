import { Link, useLocation, useParams } from "react-router-dom";
import { albums } from "../data/albums";
import { albumReturnPath, type AlbumReturnPath } from "../types/navigation";
import { AlbumDetailPage } from "./AlbumDetailPage";
import { NotFoundPage } from "./NotFoundPage";
import { CatalogueError, isMusicBrainzId } from "../features/catalogue/services/musicbrainz";
import { useAlbumDetails } from "../features/catalogue/hooks/useCatalogueQueries";
import { AlbumArtwork } from "../features/catalogue/components/AlbumArtwork";
import { knownPreview } from "../features/catalogue/editorialDiscovery";
import type { Album } from "../types/album";
import { CatalogueRequestError } from "../features/catalogue/components/CatalogueRequestError";
import { AlbumDetailSkeleton } from "../components/content-states";

function RemoteAlbumDetail({ id, returnTo }: { id: string; returnTo: AlbumReturnPath }) {
  const result = useAlbumDetails(id);
  const { state } = useLocation();
  const preview = (state?.previewAlbum as Album | undefined) ?? knownPreview(id);
  const hasPreview = preview?.id === id && typeof preview.title === 'string' && typeof preview.artist === 'string';
  const unavailable = result.isError && result.error instanceof CatalogueError && result.error.status === 503;
  if ((result.isPending || unavailable) && hasPreview) return <main className="album-detail"><div className="shell"><nav className="breadcrumbs" aria-label="Breadcrumb"><Link to={returnTo}>← Back to archive</Link></nav><article className="detail-layout record-pending"><div className="detail-artwork" data-record-cover={id} data-record-side="detail"><AlbumArtwork album={preview} priority /></div><div className="detail-content"><header className="detail-header"><p className="eyebrow">ALBUM / MUSICBRAINZ</p><h1>{preview.title}</h1><p className="detail-artist">{preview.artist}</p></header>{unavailable ? <CatalogueRequestError title="Edition details are temporarily unavailable" error={result.error} updatedAt={result.errorUpdatedAt} fetching={result.isFetching} onRetry={() => void result.refetch()} /> : <p className="record-loading" role="status">Loading record details and editions…</p>}</div></article></div></main>;
  if (result.isPending) return <main className="album-detail"><div className="shell"><AlbumDetailSkeleton /></div></main>;
  if (result.isError) {
    if (result.error instanceof CatalogueError && result.error.status === 404) return <NotFoundPage message="This album is not in MusicBrainz." />;
    return <main className="shell page-intro"><Link to={returnTo} className="record-error-back">← Back to archive</Link><CatalogueRequestError error={result.error} updatedAt={result.errorUpdatedAt} fetching={result.isFetching} onRetry={() => void result.refetch()} /></main>;
  }
  return <AlbumDetailPage key={id} album={result.data.album} remoteDetails={result.data.details} returnTo={returnTo} />;
}

export function AlbumDetailRoute() {
  const { albumId } = useParams<{ albumId: string }>();
  const { state } = useLocation();
  const returnTo = albumReturnPath(state);
  if (albumId && isMusicBrainzId(albumId)) return <RemoteAlbumDetail id={albumId} returnTo={returnTo} />;
  const album = albums.find((candidate) => String(candidate.id) === albumId);
  if (!album) return <NotFoundPage message="This album is not in the archive." />;
  return <AlbumDetailPage key={album.id} album={album} returnTo={returnTo} />;
}
