import { useMemo, useState } from "react";
import { albums } from "./data/albums";
import type { Album } from "./types/album";
import type { ExploreSort } from "./types/filters";
import type { Page } from "./types/navigation";
import { AppHeader } from "./components/layout/AppHeader";
import { AppFooter } from "./components/layout/AppFooter";
import { AlbumDetailPage } from "./pages/AlbumDetailPage";
import { LibraryPage } from "./pages/LibraryPage";
import { AboutPage } from "./pages/AboutPage";
import { ExplorePage } from "./pages/ExplorePage";

export default function App() {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<ExploreSort>("recent");
  const [selectedAlbum, setSelectedAlbum] = useState<Album | null>(null);
  const [page, setPage] = useState<Page>("Explore");

  const openAlbum = (album: Album) => {
    setSelectedAlbum(album);
    window.scrollTo({ top: 0, behavior: "auto" });
  };

  const openPage = (nextPage: Page) => {
    setSelectedAlbum(null);
    setPage(nextPage);
    window.scrollTo({ top: 0, behavior: "auto" });
  };

  const visibleAlbums = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const filtered = normalized
      ? albums.filter(({ title, artist }) =>
          `${title} ${artist}`.toLowerCase().includes(normalized),
        )
      : albums;

    if (sort === "release-year") return [...filtered].sort((a, b) => b.year - a.year);
    if (sort === "artist")
      return [...filtered].sort((a, b) => a.artist.localeCompare(b.artist));
    return filtered;
  }, [query, sort]);

  return (
    <div className="app">
      <AppHeader activePage={page} onNavigate={openPage} />
      {selectedAlbum ? (
        <AlbumDetailPage
          album={selectedAlbum}
          onBack={() => openPage(page)}
          onOpen={openAlbum}
          backLabel={page}
        />
      ) : page === "Library" ? (
        <LibraryPage onOpen={openAlbum} />
      ) : page === "About" ? (
        <AboutPage />
      ) : (
        <ExplorePage
          query={query}
          setQuery={setQuery}
          sort={sort}
          setSort={setSort}
          visibleAlbums={visibleAlbums}
          onOpen={openAlbum}
        />
      )}
      <AppFooter />
    </div>
  );
}
