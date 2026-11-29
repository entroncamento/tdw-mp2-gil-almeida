import { useMemo, useState } from "react";
import { Route, Routes } from "react-router-dom";
import { albums } from "./data/albums";
import type { ExploreSort } from "./types/filters";
import { AppLayout } from "./components/layout/AppLayout";
import { AlbumDetailRoute } from "./pages/AlbumDetailRoute";
import { LibraryPage } from "./pages/LibraryPage";
import { AboutPage } from "./pages/AboutPage";
import { ExplorePage } from "./pages/ExplorePage";
import { NotFoundPage } from "./pages/NotFoundPage";

export default function App() {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<ExploreSort>("recent");
  const visibleAlbums = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const filtered = normalized
      ? albums.filter(({ title, artist }) =>
          `${title} ${artist}`.toLowerCase().includes(normalized),
        )
      : albums;
    if (sort === "release-year") return [...filtered].sort((a, b) => b.year - a.year);
    if (sort === "artist") return [...filtered].sort((a, b) => a.artist.localeCompare(b.artist));
    return filtered;
  }, [query, sort]);

  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<ExplorePage query={query} setQuery={setQuery} sort={sort} setSort={setSort} visibleAlbums={visibleAlbums} />} />
        <Route path="albums/:albumId" element={<AlbumDetailRoute />} />
        <Route path="library" element={<LibraryPage />} />
        <Route path="about" element={<AboutPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
