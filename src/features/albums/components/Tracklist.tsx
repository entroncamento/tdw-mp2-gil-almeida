import { useId } from "react";
import type { AlbumDetails, Track } from "../../../types/album";

function durationISO(track: Track): string | undefined {
  if (track.durationMs !== undefined) return `PT${Math.floor(track.durationMs / 1000)}S`;
  const match = /^(\d+):([0-5]\d)$/.exec(track.duration ?? "");
  return match ? `PT${Number(match[1])}M${Number(match[2])}S` : undefined;
}

export function Tracklist({ details, tracks = details?.tracks ?? [], heading = "Tracklist" }: { details?: AlbumDetails; tracks?: Track[]; heading?: string }) {
  const headingId = useId();
  return (
    <section className="tracklist-section" aria-labelledby={headingId}>
      <div className="detail-section-heading">
        <h2 id={headingId}>{heading}</h2>
        {tracks.length > 0 && <span>{tracks.length} tracks</span>}
      </div>
      {tracks.length ? (
        <ol className="tracklist">
          {tracks.map((track, index) => (
            <li key={`${track.number}-${index}`}>
              <span className="track-number">{track.positionLabel ?? String(track.number).padStart(2, "0")}</span>
              <span className="track-title" title={track.title}>{track.title}</span>
              {track.duration && durationISO(track) ? <time dateTime={durationISO(track)}>{track.duration}</time> : <span className="track-duration unavailable" aria-label="Duration unavailable">{track.duration ?? "—:—"}</span>}
            </li>
          ))}
        </ol>
      ) : (
        <p className="tracklist-unavailable">Track information is not available for this release.</p>
      )}
    </section>
  );
}
