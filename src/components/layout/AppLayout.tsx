import { useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { AppHeader } from "./AppHeader";
import { AppFooter } from "./AppFooter";
import { albumReturnPath, isLibraryReturnPath } from "../../types/navigation";

export function AppLayout() {
  const { pathname, state } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [pathname]);

  const activePage = pathname === "/library" ? "Library"
    : pathname === "/friends" ? "Friends"
    : pathname === "/about" ? "About"
    : pathname === "/" ? "Explore"
    : pathname.startsWith("/albums/") ? (isLibraryReturnPath(albumReturnPath(state)) ? "Library" : "Explore")
    : undefined;

  return (
    <div className="app">
      <AppHeader activePage={activePage} />
      <Outlet />
      <AppFooter />
    </div>
  );
}
