import { useMemo, useState } from "react";
import { albums } from "../data/albums";
import { libraryEntries } from "../data/library";
import type { Album } from "../types/album";
import { isLibrarySourceFilter, type LibrarySourceFilter, type LibraryView } from "../types/library";
import { librarySortOptions, isLibrarySort, type LibrarySort } from "../types/filters";
import { EmptyLibraryState } from "../components/content-states";
import { LibraryRow } from "../features/library/components/LibraryRow";

const libraryViews: LibraryView[] = ["To Listen", "Listened", "Collection"];

export function LibraryPage({ onOpen }: { onOpen: (album: Album) => void }) {
  const [activeView, setActiveView] = useState<LibraryView>("To Listen");
  const [source, setSource] = useState<LibrarySourceFilter>("all");
  const [sortOrder, setSortOrder] = useState<LibrarySort>("newest");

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
          Records saved for later, listening history and physical releases in one place.
        </p>
        <div className="library-tabs" role="tablist" aria-label="Library views">
          {libraryViews.map((view) => {
            const count = libraryEntries.filter((entry) => entry.view === view).length;
            return (
              <button
                type="button"
                role="tab"
                aria-selected={activeView === view}
                onClick={() => {
                  setActiveView(view);
                  setSource("all");
                }}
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
                <LibraryRow entry={entry} album={album} onOpen={onOpen} key={entry.id} />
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
