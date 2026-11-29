import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { albums } from "../data/albums";
import { readExploreFilters, updateParams } from "../utils/urlFilters";
import { selectAlbums, paginateAlbums } from "../features/catalogue/catalogue";
import { Pagination } from "../components/ui/Pagination";
import { exploreSortOptions, isExploreSort, type ExploreSort } from "../types/filters";
import { SearchField } from "../features/catalogue/components/SearchField";
import { AlbumCard } from "../features/catalogue/components/AlbumCard";
import { EmptySearchResults } from "../components/content-states";

const exploreNavigation = ["Albums", "Artists", "Genres", "Labels"];

export function ExplorePage() {
  const [params, setParams] = useSearchParams();
  const { query, sort, page: requestedPage } = readExploreFilters(params);
  const filtered = useMemo(() => selectAlbums(albums, query, sort), [query, sort]);
  const { items: visibleAlbums, total, pageCount, page, first, last } = paginateAlbums(filtered, requestedPage);

  function setQuery(value: string) {
    setParams(updateParams(params, { q: value || null, page: null }), { replace: true });
  }

  function setSort(value: ExploreSort) {
    setParams(updateParams(params, { sort: value === "recent" ? null : value, page: null }));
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
              New releases, overlooked records and recent additions to the archive.
            </p>
          </div>
          <SearchField value={query} onChange={setQuery} />
        </div>
        <nav className="section-nav" aria-label="Explore categories">
          {exploreNavigation.map((item) => (
            <span
              className={item === "Albums" ? "active" : undefined}
              aria-current={item === "Albums" ? "page" : undefined}
              aria-disabled={item !== "Albums" ? true : undefined}
              key={item}
            >
              {item}
            </span>
          ))}
        </nav>
      </section>

      <section className="shell results" aria-labelledby="results-heading">
        <div className="results-toolbar">
          <p id="results-heading">
            <strong>{total ? `${first}–${last}` : "0"}</strong> of{" "}
            <span>{total} {total === 1 ? "album" : "albums"}</span>
          </p>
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

        {visibleAlbums.length ? (
          <div className="album-grid">
            {visibleAlbums.map((album) => (
              <AlbumCard album={album} key={album.id} />
            ))}
          </div>
        ) : (
          <EmptySearchResults query={query} onClear={() => setQuery("")} />
        )}
        <Pagination currentPage={page} pageCount={pageCount} pageHref={pageHref} />
      </section>
    </main>
  );
}
