import type { Album } from "../types/album";
import { exploreSortOptions, isExploreSort, type ExploreSort } from "../types/filters";
import { SearchField } from "../features/catalogue/components/SearchField";
import { AlbumCard } from "../features/catalogue/components/AlbumCard";
import { EmptySearchResults } from "../components/content-states";

const exploreNavigation = ["Albums", "Artists", "Genres", "Labels"];

type ExplorePageProps = {
  query: string;
  setQuery: (value: string) => void;
  sort: ExploreSort;
  setSort: (value: ExploreSort) => void;
  visibleAlbums: Album[];
};

export function ExplorePage({ query, setQuery, sort, setSort, visibleAlbums }: ExplorePageProps) {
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
            <strong>{visibleAlbums.length ? `1–${visibleAlbums.length}` : "0"}</strong> of{" "}
            <span>{query ? visibleAlbums.length : "1,204"} albums</span>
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
      </section>
    </main>
  );
}
