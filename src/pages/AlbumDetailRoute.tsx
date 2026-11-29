import { useLocation, useParams } from "react-router-dom";
import { albums } from "../data/albums";
import { albumReturnPath } from "../types/navigation";
import { AlbumDetailPage } from "./AlbumDetailPage";
import { NotFoundPage } from "./NotFoundPage";

export function AlbumDetailRoute() {
  const { albumId } = useParams<{ albumId: string }>();
  const { state } = useLocation();
  const album = albums.find((candidate) => String(candidate.id) === albumId);
  if (!album) return <NotFoundPage message="This album is not in the archive." />;
  return <AlbumDetailPage key={album.id} album={album} returnTo={albumReturnPath(state)} />;
}
