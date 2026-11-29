import type { AlbumDetails } from "../../../types/album";

export function Tracklist({ details }: { details: AlbumDetails }) {
  return (
    <section className="tracklist-section" aria-labelledby="tracklist-heading">
      <div className="detail-section-heading">
        <h2 id="tracklist-heading">Tracklist</h2>
        {details.tracks && <span>{details.tracks.length} tracks</span>}
      </div>
      {details.tracks?.length ? (
        <ol className="tracklist">
          {details.tracks.map((track) => (
            <li key={track.number}>
              <span className="track-number">{String(track.number).padStart(2, "0")}</span>
              <span className="track-title">{track.title}</span>
              <time className={!track.duration ? "unavailable" : undefined}>
                {track.duration ?? "—:—"}
              </time>
            </li>
          ))}
        </ol>
      ) : (
        <p className="tracklist-unavailable">
          Track information is not available for this release.
        </p>
      )}
    </section>
  );
}
