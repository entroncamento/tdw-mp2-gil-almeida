import type { Album, AlbumDetails } from "../../../types/album";
import { UnavailableMetadata } from "../../../components/content-states";

export function MetadataList({ album, details }: { album: Album; details: AlbumDetails }) {
  return (
    <dl className="metadata-list">
      <div>
        <dt>Original release</dt>
        <dd>
          {album.year !== null ? <time dateTime={`${album.year}`}>{album.year}</time> : <UnavailableMetadata />}
        </dd>
      </div>
      <div>
        <dt>Type</dt>
        <dd>{details.type}</dd>
      </div>
      <div>
        <dt>Genres</dt>
        <dd>
          {details.genres.length ? (
            details.genres.join(", ")
          ) : (
            <UnavailableMetadata text="Not catalogued" />
          )}
        </dd>
      </div>
      <div>
        <dt>Catalogue no.</dt>
        <dd>{album.catalogue ? `SPN—${album.catalogue}` : <UnavailableMetadata />}</dd>
      </div>
    </dl>
  );
}
