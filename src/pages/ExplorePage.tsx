import { useEffect, useLayoutEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { discoverySearch } from "../features/catalogue/services/discoverySearch";
import { Link, useLocation, useNavigationType, useSearchParams } from "react-router-dom";
import { useAlbumSearch, useCommunityAlbums } from "../features/catalogue/hooks/useCatalogueQueries";
import { MAX_CATALOGUE_PAGES, MUSICBRAINZ_PAGE_SIZE, localCatalogueAvailable } from "../features/catalogue/services/musicbrainz";
import { readExploreFilters, updateExploreSort, updateParams } from "../utils/urlFilters";
import { selectAlbums } from "../features/catalogue/catalogue";
import { Pagination } from "../components/ui/Pagination";
import { exploreSortOptions, isExploreSort, type ExploreSort, type AlbumScope } from "../types/filters";
import { SearchField } from "../features/catalogue/components/SearchField";
import { AlbumCard } from "../features/catalogue/components/AlbumCard";
import { FeaturedJewelCase } from "../features/catalogue/components/FeaturedJewelCase";
import { AlbumGridSkeleton, EmptySearchResults } from "../components/content-states";

import { CatalogueRequestError } from "../features/catalogue/components/CatalogueRequestError";
import { recordCover } from "../features/catalogue/motion/recordTransition";
import { committedSearch, gridDensity, normaliseCatalogueQuery } from "../features/catalogue/searchPreferences";

import { discoveryMode, exploreSource, type DiscoveryMode } from "../features/catalogue/discovery";
import { editorialAlbumSource, editorialDiscoveryPage, registrySource } from "../features/catalogue/editorialDiscovery";

const discoverySuggestions = ["Radiohead", "Deftones", "Portishead", "Ornatos Violeta"];

export function ExplorePage() {
  const { state, key } = useLocation();
  const navigationType = useNavigationType();
  const resultsSection = useRef<HTMLElement>(null);
  const scrolledPage = useRef<string>(null);
  const [params, setParams] = useSearchParams();
  const { query, sort, scope, page: requestedPage } = readExploreFilters(params);
  const normalized = normaliseCatalogueQuery(query);
  const density = gridDensity(params);
  const page = Math.min(requestedPage, MAX_CATALOGUE_PAGES);
  const canSearchLocal = localCatalogueAvailable();
  const mode = discoveryMode(params, canSearchLocal);
  const { catalogue: source, community: allowRanking, editorial } = exploreSource(mode, normalized, canSearchLocal);
  const selection = editorial ? editorialDiscoveryPage(page, scope, sort) : undefined;
  const curated = selection?.total ? selection : undefined;
  const browseRanking = !curated && allowRanking;
  const community = useCommunityAlbums(page, scope, sort, browseRanking);
  const checkingCommunity = browseRanking && community.isPending;
  const ranked = browseRanking && community.data?.available === true;
  const metadataSearch = canSearchLocal && source === "online" && Boolean(normalized);
  const discovery = useQuery({
    queryKey: ["discovery-albums", normalized, sort, scope],
    queryFn: ({ signal }) => discoverySearch(normalized, sort, scope, signal),
    enabled: metadataSearch,
    retry: false,
    staleTime: 300_000,
    select: rows => {
      const start = (page - 1) * MUSICBRAINZ_PAGE_SIZE;
      return { items: rows.slice(start, start + MUSICBRAINZ_PAGE_SIZE), total: rows.length, stale: false };
    },
  });
  const catalogue = useAlbumSearch(normalized, page, !metadataSearch && !curated && !checkingCommunity && !ranked, scope, source, sort);
  const result = ranked ? community : metadataSearch ? discovery : catalogue;
  const ratings = ranked ? community.data?.ratings : undefined;
  const total = curated?.total ?? result.data?.total ?? 0;
  const pageCount = Math.min(MAX_CATALOGUE_PAGES, Math.ceil(total / MUSICBRAINZ_PAGE_SIZE));
  const items = checkingCommunity ? [] : result.data?.items ?? [];
  const visibleAlbums = curated?.items ?? (ranked || metadataSearch || source === "local" ? items : selectAlbums(items, "", sort));
  const lead = !metadataSearch && density !== "compact" ? visibleAlbums[0] : undefined;
  const first = visibleAlbums.length ? ((curated?.page ?? page) - 1) * MUSICBRAINZ_PAGE_SIZE + 1 : 0;
  const last = first ? first + visibleAlbums.length - 1 : 0;
  const loading = !curated && (checkingCommunity || result.isPending);
  const hasPage = Boolean(curated) || result.data !== undefined;
  const canClampPage = Boolean(curated) || (!checkingCommunity && result.isSuccess);
  const failedWithoutPage = result.isError && !hasPage;

  useLayoutEffect(() => {
    // The featured album sits above the results and may only appear after the
    // query resolves. Measure the final layout and handle each Link push once.
    if (navigationType !== "PUSH" || state?.explorePage !== page || loading || scrolledPage.current === key) return;
    const section = resultsSection.current;
    if (!section) return;
    scrolledPage.current = key;
    const headerHeight = document.querySelector(".site-header")?.getBoundingClientRect().height ?? 0;
    window.scrollTo({ top: window.scrollY + section.getBoundingClientRect().top - headerHeight - 12, behavior: "instant" });
  }, [key, loading, navigationType, page, state]);

  useEffect(() => {
    if (requestedPage > MAX_CATALOGUE_PAGES) {
      setParams((current) => updateParams(current, { page: String(MAX_CATALOGUE_PAGES) }), { replace: true });
    } else if (canClampPage && page > Math.max(1, pageCount)) {
      setParams((current) => updateParams(current, { page: pageCount <= 1 ? null : String(pageCount) }), { replace: true });
    }
  }, [requestedPage, page, pageCount, canClampPage, setParams]);

  useEffect(() => {
    if (loading || !hasPage || typeof state?.focusAlbum !== 'string') return;
    const frame = requestAnimationFrame(() => {
      const target = recordCover(state.focusAlbum, 'grid');
      if (target && (document.activeElement === document.body || document.activeElement?.id === 'main-content')) target.focus({preventScroll:true});
    });
    return () => cancelAnimationFrame(frame);
  }, [key, state, loading, hasPage]);

  function setCatalogueSource(value: DiscoveryMode) {
    if (value !== mode) setParams(updateParams(params, { catalogue: value === "discovery" ? null : value, page: null, record: null }));
  }

  function setQuery(value: string) {
    const next = committedSearch(params, value);
    if (next.toString() !== params.toString()) setParams(next);
  }

  function setSort(value: ExploreSort) {
    setParams(updateExploreSort(params, value));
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
    <main className="catalogue-index prototype-explore">
      <section className="prototype-explore-intro" aria-labelledby="page-title">
        <div className="prototype-explore-hero">
          <div>
            <p className="eyebrow">CURATED DISCOVERY</p>
            <h1 id="page-title">Find the next<br />object to keep.</h1>
          </div>
          {lead && <div className="export-discovery-lead"><AlbumCard album={lead} cover={<FeaturedJewelCase album={lead} />} rating={ratings?.get(String(lead.id))} editorialSource={curated && editorialAlbumSource(lead.id)} /></div>}
        </div>
      </section>
      <section className="prototype-explore-controls" aria-label="Catalogue filters">
      <div className="prototype-explore-search"><SearchField value={normalized} onSubmit={setQuery} /></div>
            <label className="sort-control">
              <span title={metadataSearch ? "Albums and EPs from Deezer" : "Main albums excludes live releases, compilations, remixes, demos and DJ mixes"}>Album types</span>
              <select value={scope} onChange={(event) => setScope(event.currentTarget.value === "all" ? "all" : "main")}>
                <option value="main">{metadataSearch ? "Albums & EPs" : "Main albums"}</option>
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
                  <option key={value} value={value}>{value === "recent" ? (curated ? "Editorial order" : ranked ? "Community rating" : metadataSearch || source === "local" ? "Relevance" : label) : (!metadataSearch && !curated && !ranked && source === "online" ? `${label} (this page)` : label)}</option>
                ))}
              </select>
            </label>
      </section>
      <details className="shell prototype-catalogue-options"><summary>Catalogue sources and starting points</summary>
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
          <button type="button" aria-pressed={mode === "online"} onClick={() => setCatalogueSource("online")}>Online catalogue</button>
          {mode === "discovery" ? <span>Editorial selection when browsing. Album metadata from Deezer when searching.</span> : mode === "local" && <span>Imported records only · Release details may be incomplete.</span>}
        </div>}
      </details>

      <section ref={resultsSection} className={`shell results index-density-${density}`} aria-labelledby="results-heading" aria-busy={loading}>
        <div className="results-toolbar">
          <p id="results-heading" aria-live="polite">
            {loading ? "Loading catalogue…" : failedWithoutPage ? "Catalogue unavailable" : <>

              <strong>{first ? `${first}–${last}` : "0"}</strong> of{" "}
              <span>{total.toLocaleString("en-GB")} {total === 1 ? "album" : "albums"}</span>
              {total > MAX_CATALOGUE_PAGES * MUSICBRAINZ_PAGE_SIZE && <span> · First 10,000 browsable</span>}
              {normalized && <span className="index-query-label"> · “{normalized}”</span>}
              <small className="community-source">{curated ? <>SPINE editorial selection · MusicBrainz catalogue · <a href={registrySource}>National Recording Registry</a></> : ranked ? <>ListenBrainz listens · MusicBrainz ratings{community.data?.partial && " · Partial ranking, updating"}</> : source === "local" ? "Local catalogue" : metadataSearch ? "Deezer · Matches from the first 100 results" : "MusicBrainz catalogue"}</small>
            </>}
          </p>
          <div className="catalogue-controls">
            <div className="index-density" role="group" aria-label="Grid density">
              <button type="button" aria-label="Comfortable grid" title="Comfortable grid" aria-pressed={density === "comfortable"} onClick={() => setParams(updateParams(params, { density: null }))}><svg aria-hidden="true" viewBox="0 0 20 20"><path d="M2 2h7v7H2zM11 2h7v7h-7zM2 11h7v7H2zM11 11h7v7h-7z"/></svg></button>
              <button type="button" aria-label="Compact grid" title="Compact grid" aria-pressed={density === "compact"} onClick={() => setParams(updateParams(params, { density: "compact" }))}><svg aria-hidden="true" viewBox="0 0 20 20"><path d="M2 2h4v4H2zM8 2h4v4H8zM14 2h4v4h-4zM2 8h4v4H2zM8 8h4v4H8zM14 8h4v4h-4zM2 14h4v4H2zM8 14h4v4H8zM14 14h4v4h-4z"/></svg></button>
            </div>
          </div>
        </div>
        {!curated && result.isError && hasPage && <CatalogueRequestError error={result.error} updatedAt={result.errorUpdatedAt} fetching={result.isFetching} onRetry={() => void result.refetch()} compact />}
        {!curated && !ranked && canSearchLocal && source === "online" && (result.isError || result.data?.stale) && <div className="local-catalogue-notice" role="status">
          <span>You can browse previously imported albums in the local catalogue.</span>
          <button type="button" onClick={() => setCatalogueSource("local")}>Search local catalogue →</button>
        </div>}
        {!curated && !result.isError && result.data?.stale && <p className="index-cache-notice" role="status">Showing a saved catalogue page. The provider could not refresh it; results may be out of date.</p>}
        {loading ? <AlbumGridSkeleton /> : failedWithoutPage && result.isError ? (
          <CatalogueRequestError error={result.error} updatedAt={result.errorUpdatedAt} fetching={result.isFetching} onRetry={() => void result.refetch()} />
        ) : visibleAlbums.length > (lead ? 1 : 0) ? (
          <div className="album-grid">
            {(lead ? visibleAlbums.slice(1) : visibleAlbums).map((album) => (
              <AlbumCard album={album} key={album.id} rating={ratings?.get(String(album.id))} editorialSource={curated && editorialAlbumSource(album.id)} />
            ))}
          </div>
        ) : lead ? null : (
          source === "local" ? <section className="content-state local-catalogue-empty"><h2>No matching imported albums</h2><p>The local index is only a subset of MusicBrainz.</p><button type="button" onClick={() => setCatalogueSource("online")}>Search online</button></section> : <EmptySearchResults query={query} onClear={() => setQuery("")} />
        )}
        {!loading && hasPage && <Pagination currentPage={page} pageCount={pageCount} pageHref={pageHref} pageState={next => next === page ? undefined : { explorePage: next }} />}
      </section>
    </main>
  );
}
