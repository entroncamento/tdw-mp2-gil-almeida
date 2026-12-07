import { Route, Routes } from "react-router-dom";
import { AppLayout } from "./components/layout/AppLayout";
import { DiscoveryMatchPage } from "./pages/DiscoveryMatchPage";
import { AlbumDetailRoute } from "./pages/AlbumDetailRoute";
import { ArchivePage } from "./features/archive/ArchivePage";
import { FriendsPage } from "./features/library/FriendsPage";
import { LibraryPage } from "./pages/LibraryPage";
import { AboutPage } from "./pages/AboutPage";
import { ExplorePage } from "./pages/ExplorePage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { PublicAlbumListsProfile } from "./features/profile/PublicAlbumListsProfile";
import { BackofficePage } from "./features/profile/BackofficePage";
import { ProfilePage } from "./features/profile/ProfilePage";
import { ArtistPage } from "./pages/ArtistPage";
import { ArtistListeningPage } from "./pages/ArtistListeningPage";
import { ScrobbleImportProvider } from "./features/archive/ScrobbleImportProvider";

import { AuthProvider, authEnabled } from "./features/auth/AuthProvider";
import { AccountPage, LoginPage, RegisterPage, RequireAuth } from "./features/auth/AuthPages";

export default function App() {
  return (
    <AuthProvider>
      <ScrobbleImportProvider>
      <Routes>
        <Route element={<AppLayout />}>
          <Route path="discover/album" element={<DiscoveryMatchPage />} />
          <Route index element={<ExplorePage />} />
          <Route path="albums/:albumId" element={<AlbumDetailRoute />} />
          <Route path="artists/:mbid" element={<ArtistPage />} />
          <Route path="library" element={authEnabled ? <RequireAuth><LibraryPage /></RequireAuth> : <LibraryPage />} />
          {authEnabled && <>
            <Route path="artists/:mbid/listening" element={<RequireAuth><ArtistListeningPage /></RequireAuth>} />
            <Route path="archive" element={<RequireAuth><ArchivePage /></RequireAuth>} />
            <Route path="friends" element={<RequireAuth><FriendsPage /></RequireAuth>} />
            <Route path="login" element={<LoginPage />} />
            <Route path="register" element={<RegisterPage />} />
            <Route path="admin/*" element={<RequireAuth><BackofficePage /></RequireAuth>} />
            <Route path="account" element={<AccountPage />} />
            <Route path="profile" element={<RequireAuth><ProfilePage /></RequireAuth>} />
          </>}
          <Route path="profiles/:userId" element={<PublicAlbumListsProfile />} />
          <Route path="user/:username" element={<PublicAlbumListsProfile />} />
          <Route path="about" element={<AboutPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
      </ScrobbleImportProvider>
    </AuthProvider>
  );
}
