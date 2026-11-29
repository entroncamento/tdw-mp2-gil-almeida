import { useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { AppHeader } from "./AppHeader";
import { AppFooter } from "./AppFooter";
import { albumReturnPath } from "../../types/navigation";

export function AppLayout() {
  const { pathname, state } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [pathname]);

  const activePage = pathname === "/library" ? "Library"
    : pathname === "/about" ? "About"
    : pathname === "/" ? "Explore"
    : pathname.startsWith("/albums/") ? (albumReturnPath(state) === "/library" ? "Library" : "Explore")
    : undefined;

  return (
    <div className="app">
      <AppHeader activePage={activePage} />
      <Outlet />
      <AppFooter />
    </div>
  );
}
