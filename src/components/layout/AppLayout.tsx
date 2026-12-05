import { useArchiveScroll } from "./useArchiveScroll";
import { Outlet, useLocation } from "react-router-dom";
import { AppHeader } from "./AppHeader";
import { FeedbackProvider } from "../ui/Feedback";
import { AppFooter } from "./AppFooter";
import { albumReturnPath, isLibraryReturnPath } from "../../types/navigation";

export function AppLayout() {
  const { pathname, state } = useLocation();
  useArchiveScroll();

  const activePage = pathname === "/library" ? "Library"
    : pathname === "/friends" ? "Friends"
    : pathname === "/about" ? "About"
    : pathname === "/" ? "Explore"
    : pathname.startsWith("/albums/") ? (isLibraryReturnPath(albumReturnPath(state)) ? "Library" : "Explore")
    : undefined;

  return (
    <FeedbackProvider><div className="app editorial-app">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <AppHeader activePage={activePage} />
      <div id="main-content" tabIndex={-1}><Outlet /></div>
      <AppFooter />
    </div></FeedbackProvider>
  );
}
