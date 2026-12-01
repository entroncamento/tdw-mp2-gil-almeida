import { Route, Routes } from "react-router-dom";
import { AppLayout } from "./components/layout/AppLayout";
import { AlbumDetailRoute } from "./pages/AlbumDetailRoute";
import { FriendsPage } from "./features/library/FriendsPage";
import { LibraryPage } from "./pages/LibraryPage";
import { AboutPage } from "./pages/AboutPage";
import { ExplorePage } from "./pages/ExplorePage";
import { NotFoundPage } from "./pages/NotFoundPage";

import { AuthProvider, authEnabled } from "./features/auth/AuthProvider";
import { AccountPage, LoginPage, RegisterPage, RequireAuth } from "./features/auth/AuthPages";

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route element={<AppLayout />}>
          <Route index element={<ExplorePage />} />
          <Route path="albums/:albumId" element={<AlbumDetailRoute />} />
          <Route path="library" element={authEnabled ? <RequireAuth><LibraryPage /></RequireAuth> : <LibraryPage />} />
          {authEnabled && <>
            <Route path="friends" element={<RequireAuth><FriendsPage /></RequireAuth>} />
            <Route path="login" element={<LoginPage />} />
            <Route path="register" element={<RegisterPage />} />
            <Route path="account" element={<AccountPage />} />
          </>}
          <Route path="about" element={<AboutPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </AuthProvider>
  );
}
