import type { AlbumReturnPath } from "../../../types/navigation";
import { albums } from "../../../data/albums";
import type { Album, AlbumDetails } from "../../../types/album";
import { AlbumCard } from "../../catalogue/components/AlbumCard";

export function RelatedReleases({
  details,
  returnTo,
}: {
  details: AlbumDetails;
  returnTo: AlbumReturnPath;
}) {
  const relatedAlbums = details.relatedAlbumIds
    .map((id) => albums.find((album) => album.id === id))
    .filter((album): album is Album => Boolean(album));

  if (!relatedAlbums.length) return null;

  return (
    <section className="related-section" aria-labelledby="related-heading">
      <div className="detail-section-heading">
        <h2 id="related-heading">Related releases</h2>
        <span>From the archive</span>
      </div>
      <div className="related-grid">
        {relatedAlbums.map((album) => (
          <AlbumCard album={album} returnTo={returnTo} key={album.id} />
        ))}
      </div>
    </section>
  );
}
