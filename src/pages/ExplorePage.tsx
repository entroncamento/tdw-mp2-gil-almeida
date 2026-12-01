import { useEffect } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { useAlbumSearch } from "../features/catalogue/hooks/useCatalogueQueries";
import { MAX_CATALOGUE_PAGES, MUSICBRAINZ_PAGE_SIZE, localCatalogueAvailable } from "../features/catalogue/services/musicbrainz";
import { readExploreFilters, updateParams } from "../utils/urlFilters";
import { selectAlbums } from "../features/catalogue/catalogue";
import { Pagination } from "../components/ui/Pagination";
import { exploreSortOptions, isExploreSort, type ExploreSort, type AlbumScope } from "../types/filters";
import { SearchField } from "../features/catalogue/components/SearchField";
import { AlbumCard } from "../features/catalogue/components/AlbumCard";
import { AlbumGridSkeleton, EmptySearchResults } from "../components/content-states";

import { CatalogueRequestError } from "../features/catalogue/components/CatalogueRequestError";
import { recordCover } from "../features/catalogue/motion/recordTransition";
import { committedSearch, gridDensity, normaliseCatalogueQuery } from "../features/catalogue/searchPreferences";

import { additionalMatches, discoveryMode, discoverySource, shouldSearchComplement, type DiscoveryMode } from "../features/catalogue/discovery";

const discoverySuggestions = ["Radiohead", "Deftones", "Portishead", "Ornatos Violeta"];

export function ExplorePage() {
  const { state, key } = useLocation();
  const [params, setParams] = useSearchParams();
  const { query, sort, scope, page: requestedPage } = readExploreFilters(params);
  const normalized = normaliseCatalogueQuery(query);
  const density = gridDensity(params);
  const page = Math.min(requestedPage, MAX_CATALOGUE_PAGES);
  const canSearchLocal = localCatalogueAvailable();
  const mode = discoveryMode(params, canSearchLocal);
  const source = discoverySource(mode);
  const result = useAlbumSearch(normalized, page, true, scope, source);
  const showComplement = shouldSearchComplement(mode, normalized, page, result.data !== undefined || !result.isPending);
  const complement = useAlbumSearch(normalized, 1, showComplement, scope, "online");
  const globalMatches = additionalMatches(result.data?.items ?? [], complement.data?.items ?? []);
  const total = result.data?.total ?? 0;
  const pageCount = Math.min(MAX_CATALOGUE_PAGES, Math.ceil(total / MUSICBRAINZ_PAGE_SIZE));
  const visibleAlbums = selectAlbums(result.data?.items ?? [], "", sort);
  const first = visibleAlbums.length ? (page - 1) * MUSICBRAINZ_PAGE_SIZE + 1 : 0;
  const last = first ? first + visibleAlbums.length - 1 : 0;
  const loading = result.isPending;
  const hasPage = result.data !== undefined;
  const failedWithoutPage = result.isError && !hasPage;

  useEffect(() => {
    if (requestedPage > MAX_CATALOGUE_PAGES) {
      setParams((current) => updateParams(current, { page: String(MAX_CATALOGUE_PAGES) }), { replace: true });
    } else if (result.isSuccess && page > Math.max(1, pageCount)) {
      setParams((current) => updateParams(current, { page: pageCount <= 1 ? null : String(pageCount) }), { replace: true });
    }
  }, [requestedPage, page, pageCount, result.isSuccess, setParams]);

  useEffect(() => {
    if (loading || !hasPage || typeof state?.focusAlbum !== 'string') return;
    const frame = requestAnimationFrame(() => {
      const target = recordCover(state.focusAlbum, 'grid');
      if (target && (document.activeElement === document.body || document.activeElement?.id === 'main-content')) target.focus({preventScroll:true});
    });
    return () => cancelAnimationFrame(frame);
  }, [key, state, loading, hasPage, showComplement, complement.data]);

  function setCatalogueSource(value: DiscoveryMode) {
    if (value !== mode) setParams(updateParams(params, { catalogue: value === "discovery" ? null : value, page: null, record: null }));
  }

  function setQuery(value: string) {
    const next = committedSearch(params, value);
    if (next.toString() !== params.toString()) setParams(next);
  }

  function setSort(value: ExploreSort) {
    setParams(updateParams(params, { sort: value === "recent" ? null : value, record: null }));
  }

  function setScope(value: AlbumScope) {
    setParams(updateParams(params, { scope: value === "main" ? null : value, page: null, record: null }));
  }

  function discoveryHref(value: string) {
    const search = committedSearch(params, value).toString();
    return search ? `/?${search}` : "/";
  }

  function pageHref(value: number) {
    const search = updateParams(params, { page: value === 1 ? null : String(value), record: null }).toString();
    return search ? `/?${search}` : "/";
  }

  return (
    <main className="catalogue-index">
      <section className="shell page-intro" aria-labelledby="page-title">
        <div className="title-row">
          <div>
            <p className="eyebrow">01 / THE INDEX</p>
            <h1 id="page-title">Explore records<span className="index-title-dot">.</span></h1>
            <p className="intro-copy">
              A catalogue of recorded music. Find a record, inspect its editions, make it yours.
            </p>
          </div>
          <SearchField value={normalized} onSubmit={setQuery} />
        </div>
        <nav className="section-nav discovery-nav" aria-label="Suggested catalogue searches">
          <span className="discovery-label">Starting points</span>
          <Link to={discoveryHref("")} aria-current={!normalized ? "page" : undefined}>Browse catalogue</Link>
          {discoverySuggestions.map((artist) => (
            <Link key={artist} to={discoveryHref(artist)}
              aria-current={normalized.toLowerCase() === artist.toLowerCase() ? "page" : undefined}>
              {artist}
            </Link>
          ))}
        </nav>
        {canSearchLocal && <div className="local-catalogue-switch" role="group" aria-label="Catalogue source">
          <button type="button" aria-pressed={mode === "discovery"} onClick={() => setCatalogueSource("discovery")}>Discovery</button>
          <button type="button" aria-pressed={mode === "local"} onClick={() => setCatalogueSource("local")}>Local only</button>
          <button type="button" aria-pressed={mode === "online"} onClick={() => setCatalogueSource("online")}>MusicBrainz</button>
          {mode === "discovery" ? <span>Local results first (partial index). Availability and release status may be incomplete.</span> : mode === "local" && <span>Previously imported albums only. Availability and release status may be incomplete.</span>}
        </div>}
      </section>

      <section className={`shell results index-density-${density}`} aria-labelledby="results-heading" aria-busy={loading}>
        <div className="results-toolbar">
          <p id="results-heading" aria-live="polite">
            {loading ? "Loading catalogue…" : failedWithoutPage ? "Catalogue unavailable" : <>
              {source === "local" && <span>Local catalogue · </span>}
              <strong>{first ? `${first}–${last}` : "0"}</strong> of{" "}
              <span>{total.toLocaleString("en-GB")} {total === 1 ? "album" : "albums"}</span>
              {total > MAX_CATALOGUE_PAGES * MUSICBRAINZ_PAGE_SIZE && <span> · First 10,000 browsable</span>}
              {normalized && <span className="index-query-label"> · “{normalized}”</span>}
            </>}
          </p>
          <div className="catalogue-controls">
            <label className="sort-control">
              <span title="Main albums excludes live releases, compilations, remixes, demos and DJ mixes">Album types</span>
              <select value={scope} onChange={(event) => setScope(event.currentTarget.value === "all" ? "all" : "main")}>
                <option value="main">Main albums</option>
                <option value="all">All album types</option>
              </select>
            </label>
            <label className="sort-control">
              <span>Sort by</span>
              <select
                value={sort}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  if (isExploreSort(value)) setSort(value);
                }}
              >
                {exploreSortOptions.map(({ value, label }) => (
                  <option key={value} value={value}>{source === "local" && value === "recent" ? "Relevance" : label}</option>
                ))}
              </select>
            </label>
            <div className="index-density" role="group" aria-label="Grid density">
              <button type="button" aria-label="Comfortable grid" title="Comfortable grid" aria-pressed={density === "comfortable"} onClick={() => setParams(updateParams(params, { density: null }))}><svg aria-hidden="true" viewBox="0 0 20 20"><path d="M2 2h7v7H2zM11 2h7v7h-7zM2 11h7v7H2zM11 11h7v7h-7z"/></svg></button>
              <button type="button" aria-label="Compact grid" title="Compact grid" aria-pressed={density === "compact"} onClick={() => setParams(updateParams(params, { density: "compact" }))}><svg aria-hidden="true" viewBox="0 0 20 20"><path d="M2 2h4v4H2zM8 2h4v4H8zM14 2h4v4h-4zM2 8h4v4H2zM8 8h4v4H8zM14 8h4v4h-4zM2 14h4v4H2zM8 14h4v4H8zM14 14h4v4h-4z"/></svg></button>
            </div>
          </div>
        </div>
        {result.isError && hasPage && <CatalogueRequestError error={result.error} updatedAt={result.errorUpdatedAt} fetching={result.isFetching} onRetry={() => void result.refetch()} compact />}
        {canSearchLocal && source === "online" && (result.isError || result.data?.stale) && <div className="local-catalogue-notice" role="status">
          <span>You can browse previously imported albums without contacting MusicBrainz.</span>
          <button type="button" onClick={() => setCatalogueSource("local")}>Search local catalogue →</button>
        </div>}
        {!result.isError && result.data?.stale && <p className="index-cache-notice" role="status">Showing a saved catalogue page. The provider could not refresh it; results may be out of date.</p>}
        {loading ? <AlbumGridSkeleton /> : failedWithoutPage && result.isError ? (
          <CatalogueRequestError error={result.error} updatedAt={result.errorUpdatedAt} fetching={result.isFetching} onRetry={() => void result.refetch()} />
        ) : visibleAlbums.length ? (
          <div className="album-grid">
            {visibleAlbums.map((album) => (
              <AlbumCard album={album} key={album.id} />
            ))}
          </div>
        ) : (
          source === "local" ? <section className="content-state local-catalogue-empty"><h2>No matching imported albums</h2><p>{mode === "discovery" && showComplement ? "Check the wider catalogue below. The local index is only a subset of MusicBrainz." : "This does not mean the album is absent from MusicBrainz."}</p><button type="button" onClick={() => setCatalogueSource("online")}>Search MusicBrainz</button></section> : <EmptySearchResults query={query} onClear={() => setQuery("")} />
        )}
        {!loading && hasPage && <Pagination currentPage={page} pageCount={pageCount} pageHref={pageHref} />}
      </section>
      {showComplement && <section className={`shell results index-density-${density}`} aria-labelledby="global-results-heading" aria-busy={complement.isPending}>
        <div className="local-catalogue-notice">
          <div>
            <h2 id="global-results-heading">MusicBrainz / additional matches</h2>
            <p>Additional matches from the first MusicBrainz page. Records already visible above are omitted here.</p>
          </div>
          <button type="button" onClick={() => setCatalogueSource("online")}>View full MusicBrainz results</button>
        </div>
        {complement.isError && <CatalogueRequestError error={complement.error} updatedAt={complement.errorUpdatedAt} fetching={complement.isFetching} onRetry={() => void complement.refetch()} title="MusicBrainz is unavailable" compact={complement.data !== undefined} />}
        {!complement.isError && complement.data?.stale && <p className="index-cache-notice" role="status">Showing a saved MusicBrainz page. Results may be out of date.</p>}
        {complement.isPending ? <AlbumGridSkeleton /> : globalMatches.length > 0 ? (
          <div className="album-grid">
            {selectAlbums(globalMatches, "", sort).map(album => <AlbumCard album={album} key={album.id} />)}
          </div>
        ) : complement.data && <p className="index-cache-notice" role="status">{complement.data.items.length ? "All matches on this MusicBrainz page are already shown above." : "No matches on the first MusicBrainz page."}</p>}
      </section>}
    </main>
  );
}
