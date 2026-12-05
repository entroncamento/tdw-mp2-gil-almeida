import { useEffect, useState } from 'react';
import { CatalogueError } from '../services/musicbrainz';
import { retrySeconds } from '../motion/retrySeconds';

export function CatalogueRequestError({error,updatedAt,fetching,onRetry,title,compact = false}: {error: Error;updatedAt: number;fetching: boolean;onRetry: () => void;title?: string;compact?: boolean}) {
  const temporary = error instanceof CatalogueError && error.status === 503;
  const hint = error instanceof CatalogueError ? error.retryAfterMs : undefined;
  const [now,setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    if (hint === undefined) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [updatedAt,hint]);
  const seconds = retrySeconds(updatedAt,hint,now);
  return <section className={compact ? "index-cache-notice index-cache-error" : "content-state request-error catalogue-unavailable"} role="alert">
    {!compact && <p className="state-label">{temporary ? 'CATALOGUE TEMPORARILY UNAVAILABLE' : 'REQUEST ERROR'}</p>}
    <h2>{compact ? "Showing previously loaded results" : title ?? (temporary ? 'The catalogue needs a moment.' : 'Unable to load this content')}</h2>
    <p>{compact ? 'This page is still available from the browser cache. Refresh failed, so it may be out of date.' : temporary ? 'The catalogue service is temporarily busy. No catalogue data was returned for this request. Try again when the service is available.' : error.message}</p>
    <button type="button" disabled={fetching || seconds > 0} onClick={() => {
      if (!fetching && retrySeconds(updatedAt,hint,Date.now()) === 0) onRetry();
    }}>{fetching ? 'Retrying…' : seconds > 0 ? `Retry in ${seconds}s` : 'Retry'}</button>
  </section>;
}
