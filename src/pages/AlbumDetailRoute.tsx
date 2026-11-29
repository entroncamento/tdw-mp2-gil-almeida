import { useLocation, useParams } from "react-router-dom";
import { albums } from "../data/albums";
import { albumReturnPath, type AlbumReturnPath } from "../types/navigation";
import { AlbumDetailPage } from "./AlbumDetailPage";
import { NotFoundPage } from "./NotFoundPage";
import { CatalogueError, isMusicBrainzId } from "../features/catalogue/services/musicbrainz";
import { useAlbumDetails } from "../features/catalogue/hooks/useCatalogueQueries";
import { AlbumDetailSkeleton, RequestErrorState } from "../components/content-states";

function RemoteAlbumDetail({ id, returnTo }: { id: string; returnTo: AlbumReturnPath }) {
  const result = useAlbumDetails(id);
  if (result.isPending) return <main className="album-detail"><div className="shell"><AlbumDetailSkeleton /></div></main>;
  if (result.isError) {
    if (result.error instanceof CatalogueError && result.error.status === 404) return <NotFoundPage message="This album is not in MusicBrainz." />;
    return <main className="shell page-intro"><RequestErrorState message={result.error.message} onRetry={() => void result.refetch()} /></main>;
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
