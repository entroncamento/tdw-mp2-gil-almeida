import { authEnabled } from "../features/auth/AuthProvider";
import { LibraryLive } from "../features/library/LibraryLive";
import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { libraryViewValues, readLibraryFilters, updateParams } from "../utils/urlFilters";
import { albums } from "../data/albums";
import { libraryEntries } from "../data/library";
import { isLibrarySourceFilter, type LibrarySourceFilter, type LibraryView } from "../types/library";
import { librarySortOptions, isLibrarySort, type LibrarySort } from "../types/filters";
import { EmptyLibraryState } from "../components/content-states";
import { LibraryRow } from "../features/library/components/LibraryRow";

const libraryViews: LibraryView[] = ["To Listen", "Listened", "Collection"];

export function LibraryPage() {
  return authEnabled ? <LibraryLive /> : <DemoLibraryPage />;
}

function DemoLibraryPage() {
  const [params, setParams] = useSearchParams();
  const { activeView, source, sortOrder } = readLibraryFilters(params);

  function setActiveView(view: LibraryView) {
    setParams(updateParams(params, { view: view === "To Listen" ? null : libraryViewValues[view], source: null }));
  }
  function setSource(value: LibrarySourceFilter) {
    setParams(updateParams(params, { source: value === "all" ? null : value }));
  }
  function setSortOrder(value: LibrarySort) {
    setParams(updateParams(params, { sort: value === "newest" ? null : value }));
  }

  const entries = useMemo(() => {
    const filtered = libraryEntries.filter(
      (entry) =>
        entry.view === activeView &&
        (activeView !== "To Listen" || source === "all" || entry.source === source),
    );

    return [...filtered].sort((a, b) => {
      if (sortOrder === "oldest") return a.dateAdded.localeCompare(b.dateAdded);
      if (sortOrder === "album") {
        const albumA = albums.find((album) => album.id === a.albumId)?.title ?? "";
        const albumB = albums.find((album) => album.id === b.albumId)?.title ?? "";
        return albumA.localeCompare(albumB);
      }
      return b.dateAdded.localeCompare(a.dateAdded);
    });
  }, [activeView, source, sortOrder]);

  return (
    <main className="library-page">
      <section className="shell library-intro" aria-labelledby="library-title">
        <p className="eyebrow">PERSONAL ARCHIVE / LIBRARY</p>
        <h1 id="library-title">Your library</h1>
        <p className="intro-copy">
          Demo library with sample records. Live album persistence is not implemented yet.
        </p>
        <div className="library-tabs" role="group" aria-label="Library views">
          {libraryViews.map((view) => {
            const count = libraryEntries.filter((entry) => entry.view === view).length;
            return (
              <button
                type="button"
                aria-pressed={activeView === view}
                onClick={() => setActiveView(view)}
                key={view}
              >
                {view}
                <span>{String(count).padStart(2, "0")}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="shell library-results" aria-labelledby="library-results-heading">
        <div className="library-toolbar">
          <p id="library-results-heading">
            <strong>{entries.length}</strong> {entries.length === 1 ? "release" : "releases"}
          </p>
          <div className="library-filters">
            {activeView === "To Listen" && (
              <label className="sort-control">
                <span>Source</span>
                <select
                  value={source}
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    if (isLibrarySourceFilter(value)) setSource(value);
                  }}
                >
                  <option value="all">All sources</option>
                  <option value="self">Saved by me</option>
                  <option value="friend">From friends</option>
                </select>
              </label>
            )}
            <label className="sort-control">
              <span>Sort by</span>
              <select
                value={sortOrder}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  if (isLibrarySort(value)) setSortOrder(value);
                }}
              >
                {librarySortOptions.map(({ value, label }) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {entries.length ? (
          <ol className="library-list">
            {entries.map((entry) => {
              const album = albums.find((candidate) => candidate.id === entry.albumId);
              return album ? (
                <LibraryRow entry={entry} album={album} key={entry.id} />
              ) : null;
            })}
          </ol>
        ) : (
          <EmptyLibraryState
            view={activeView}
            sourceFiltered={activeView === "To Listen" && source !== "all"}
            onResetSource={() => setSource("all")}
          />
        )}
      </section>
    </main>
  );
}
