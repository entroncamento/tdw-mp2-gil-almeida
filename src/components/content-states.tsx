import { useId } from "react";
import type { LibraryView } from "../types/library";

export type MissingArtworkProps = {
  albumTitle: string;
  catalogue: string;
};

export function MissingArtwork({ albumTitle, catalogue }: MissingArtworkProps) {
  return (
    <div
      className="artwork artwork-missing"
      role="img"
      aria-label={`No artwork available for ${albumTitle}`}
    >
      <span>NO IMAGE</span>
      {catalogue && <span>SPN—{catalogue}</span>}
    </div>
  );
}

export type AlbumGridSkeletonProps = {
  count?: number;
  label?: string;
};

export function AlbumGridSkeleton({
  count = 10,
  label = "Loading albums",
}: AlbumGridSkeletonProps) {
  return (
    <div className="state-loading" role="status" aria-label={label}>
      <span className="sr-only">{label}</span>
      <div className="album-grid" aria-hidden="true">
        {Array.from({ length: count }, (_, index) => (
          <div className="skeleton-album" key={index}>
            <div className="skeleton-block skeleton-artwork" />
            <div className="skeleton-album-info">
              <div className="skeleton-line skeleton-title" />
              <div className="skeleton-line skeleton-subtitle" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export type AlbumDetailSkeletonProps = {
  label?: string;
};

export function AlbumDetailSkeleton({ label = "Loading album details" }: AlbumDetailSkeletonProps) {
  return (
    <div className="state-loading skeleton-detail detail-layout" role="status" aria-label={label}>
      <span className="sr-only">{label}</span>
      <div className="skeleton-block skeleton-detail-artwork" aria-hidden="true" />
      <div className="skeleton-detail-content" aria-hidden="true">
        <div className="skeleton-detail-header">
          <div className="skeleton-line skeleton-label" />
          <div className="skeleton-line skeleton-heading" />
          <div className="skeleton-line skeleton-artist" />
        </div>
        <div className="skeleton-metadata">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index}>
              <div className="skeleton-line skeleton-meta-label" />
              <div className="skeleton-line skeleton-meta-value" />
            </div>
          ))}
        </div>
        <div className="skeleton-block skeleton-action" />
        <div className="skeleton-tracklist">
          <div className="skeleton-line skeleton-section-label" />
          {Array.from({ length: 6 }, (_, index) => (
            <div className="skeleton-track" key={index}>
              <div className="skeleton-line skeleton-track-number" />
              <div className="skeleton-line skeleton-track-title" />
              <div className="skeleton-line skeleton-track-time" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export type LibraryRowSkeletonProps = {
  count?: number;
  label?: string;
};

export function LibraryRowSkeleton({
  count = 8,
  label = "Loading library",
}: LibraryRowSkeletonProps) {
  return (
    <div className="state-loading" role="status" aria-label={label}>
      <span className="sr-only">{label}</span>
      <div className="library-list skeleton-library" aria-hidden="true">
        {Array.from({ length: count }, (_, index) => (
          <div className="library-row skeleton-library-row" key={index}>
            <div className="skeleton-block skeleton-library-artwork" />
            <div>
              <div className="skeleton-line skeleton-library-title" />
              <div className="skeleton-line skeleton-library-artist" />
            </div>
            <div className="skeleton-line skeleton-library-date" />
            <div className="skeleton-line skeleton-library-status" />
            <div className="skeleton-line skeleton-library-open" />
          </div>
        ))}
      </div>
    </div>
  );
}

export type RequestErrorStateProps = {
  onRetry: () => void;
  title?: string;
  message?: string;
  retryLabel?: string;
};

export function RequestErrorState({
  onRetry,
  title = "Unable to load this content",
  message = "Something went wrong while requesting the archive. Try again.",
  retryLabel = "Retry",
}: RequestErrorStateProps) {
  const titleId = useId();

  return (
    <section className="content-state request-error" role="alert" aria-labelledby={titleId}>
      <p className="state-label">REQUEST ERROR</p>
      <h2 id={titleId}>{title}</h2>
      <p>{message}</p>
      <button type="button" onClick={onRetry}>
        {retryLabel}
      </button>
    </section>
  );
}

export type EmptySearchResultsProps = {
  query: string;
  onClear: () => void;
};

export function EmptySearchResults({ query, onClear }: EmptySearchResultsProps) {
  const titleId = useId();

  return (
    <section className="content-state empty-state" aria-labelledby={titleId}>
      <p className="state-label">NO MATCHES</p>
      <h2 id={titleId}>Nothing found for “{query}”</h2>
      <p>Try another album or artist name, or clear the current search.</p>
      <button type="button" onClick={onClear}>
        Clear search
      </button>
    </section>
  );
}

export type EmptyLibraryStateProps = {
  view: LibraryView;
  sourceFiltered?: boolean;
  onResetSource?: () => void;
};

export function EmptyLibraryState({
  view,
  sourceFiltered = false,
  onResetSource,
}: EmptyLibraryStateProps) {
  const titleId = useId();
  const description =
    view === "To Listen"
      ? sourceFiltered
        ? "No albums from this source are waiting in your queue."
        : "Albums you save for later will appear here."
      : view === "Listened"
        ? "Albums you mark as listened will appear here."
        : "Physical releases you add to your collection will appear here.";

  return (
    <section className="content-state library-empty" aria-labelledby={titleId}>
      <p className="state-label">NOTHING HERE YET</p>
      <h2 id={titleId}>{view} is empty</h2>
      <p>{description}</p>
      {sourceFiltered && onResetSource && (
        <button type="button" onClick={onResetSource}>
          Show all sources
        </button>
      )}
    </section>
  );
}

export type UnavailableMetadataProps = {
  text?: string;
};

export function UnavailableMetadata({ text = "Not available" }: UnavailableMetadataProps) {
  return <span className="unavailable-content">{text}</span>;
}
