import { useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useDebouncedValue } from "../hooks/useDebouncedValue";
import { useAlbumSearch } from "../features/catalogue/hooks/useCatalogueQueries";
import { MAX_CATALOGUE_PAGES, MUSICBRAINZ_PAGE_SIZE } from "../features/catalogue/services/musicbrainz";
import { readExploreFilters, updateParams } from "../utils/urlFilters";
import { selectAlbums } from "../features/catalogue/catalogue";
import { Pagination } from "../components/ui/Pagination";
import { exploreSortOptions, isExploreSort, type ExploreSort, type AlbumScope } from "../types/filters";
import { SearchField } from "../features/catalogue/components/SearchField";
import { AlbumCard } from "../features/catalogue/components/AlbumCard";
import { AlbumGridSkeleton, EmptySearchResults, RequestErrorState } from "../components/content-states";

const discoverySuggestions = ["Radiohead", "Deftones", "Portishead", "Ornatos Violeta"];

export function ExplorePage() {
  const [params, setParams] = useSearchParams();
  const { query, sort, scope, page: requestedPage } = readExploreFilters(params);
  const normalized = query.trim().slice(0, 120);
  const debounced = useDebouncedValue(normalized, 600);
  const page = Math.min(requestedPage, MAX_CATALOGUE_PAGES);
  const waiting = normalized !== debounced;
  const result = useAlbumSearch(debounced, page, !waiting, scope);
  const total = result.data?.total ?? 0;
  const pageCount = Math.min(MAX_CATALOGUE_PAGES, Math.ceil(total / MUSICBRAINZ_PAGE_SIZE));
  const visibleAlbums = selectAlbums(result.data?.items ?? [], "", sort);
  const first = visibleAlbums.length ? (page - 1) * MUSICBRAINZ_PAGE_SIZE + 1 : 0;
  const last = first ? first + visibleAlbums.length - 1 : 0;
  const loading = waiting || result.isPending;

  useEffect(() => {
    if (!waiting && requestedPage > MAX_CATALOGUE_PAGES) {
      setParams((current) => updateParams(current, { page: String(MAX_CATALOGUE_PAGES) }), { replace: true });
    } else if (!waiting && result.isSuccess && page > Math.max(1, pageCount)) {
      setParams((current) => updateParams(current, { page: pageCount <= 1 ? null : String(pageCount) }), { replace: true });
    }
  }, [waiting, requestedPage, page, pageCount, result.isSuccess, setParams]);

  function setQuery(value: string) {
    setParams(updateParams(params, { q: value || null, page: null }), { replace: true });
  }

  function setSort(value: ExploreSort) {
    setParams(updateParams(params, { sort: value === "recent" ? null : value }));
  }

  function setScope(value: AlbumScope) {
    setParams(updateParams(params, { scope: value === "main" ? null : value, page: null }));
  }

  function pageHref(value: number) {
    const search = updateParams(params, { page: value === 1 ? null : String(value) }).toString();
    return search ? `/?${search}` : "/";
  }

  return (
    <main>
      <section className="shell page-intro" aria-labelledby="page-title">
        <div className="title-row">
          <div>
            <p className="eyebrow">CATALOGUE / 001</p>
            <h1 id="page-title">Explore albums</h1>
            <p className="intro-copy">
              Browse album release groups from MusicBrainz. Main albums excludes live releases, compilations, remixes, demos and DJ mixes.
            </p>
          </div>
          <SearchField value={query} onChange={setQuery} />
        </div>
        <nav className="section-nav discovery-nav" aria-label="Suggested catalogue searches">
          <span className="discovery-label">Explore</span>
          <Link to={scope === "all" ? "/?scope=all" : "/"} aria-current={!normalized ? "page" : undefined}>Browse catalogue</Link>
          {discoverySuggestions.map((artist) => (
            <Link key={artist} to={`/?${new URLSearchParams({ q: artist, ...(scope === "all" ? { scope } : {}) })}`}
              aria-current={normalized.toLowerCase() === artist.toLowerCase() ? "page" : undefined}>
              {artist}
            </Link>
          ))}
        </nav>
      </section>

      <section className="shell results" aria-labelledby="results-heading">
        <div className="results-toolbar">
          <p id="results-heading">
            {loading ? "Loading catalogue…" : result.isError ? "Catalogue unavailable" : <>
              <strong>{first ? `${first}–${last}` : "0"}</strong> of{" "}
              <span>{total.toLocaleString("en-GB")} {total === 1 ? "album" : "albums"}</span>
              {total > MAX_CATALOGUE_PAGES * MUSICBRAINZ_PAGE_SIZE && <span> · First 10,000 browsable</span>}
            </>}
          </p>
          <div className="catalogue-controls">
            <label className="sort-control">
              <span>Album types</span>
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
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {loading ? <AlbumGridSkeleton /> : result.isError ? (
          <RequestErrorState onRetry={() => void result.refetch()} message={result.error.message} />
        ) : visibleAlbums.length ? (
          <div className="album-grid">
            {visibleAlbums.map((album) => (
              <AlbumCard album={album} key={album.id} />
            ))}
          </div>
        ) : (
          <EmptySearchResults query={query} onClear={() => setQuery("")} />
        )}
        {!loading && !result.isError && <Pagination currentPage={page} pageCount={pageCount} pageHref={pageHref} />}
      </section>
    </main>
  );
}
