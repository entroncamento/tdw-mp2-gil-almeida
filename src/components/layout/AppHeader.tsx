import { CommandPalette } from "./CommandPalette";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../../features/auth/AuthProvider";
import type { Page } from "../../types/navigation";

type NavigationItem = { label: Page; to: "/" | "/library" | "/about" | "/friends" };

const primaryNavigation: NavigationItem[] = [
  { label: "Explore", to: "/" },
  { label: "Library", to: "/library" },
  { label: "Friends", to: "/friends" },
  { label: "About", to: "/about" },
];

export function AppHeader({ activePage }: { activePage?: Page }) {
  const auth = useAuth();
  const location = useLocation();
  return (
    <header className="site-header">
      <div className="shell header-inner">
        <Link className="wordmark" to="/" aria-label="spine. home">
          <svg className="index-symbol" aria-hidden="true" viewBox="0 0 40 40" fill="none"><path d="M5 5h8v30H5z" fill="currentColor"/><circle cx="25" cy="20" r="14" stroke="currentColor" strokeWidth="1.7"/><circle cx="25" cy="20" r="4" stroke="currentColor" strokeWidth="1.7"/><path d="M15 10l20 20M15 30l20-20" stroke="currentColor" strokeWidth=".7" opacity=".55"/></svg>
          <span className="index-wordmark">SPINE<span>RECORD ARCHIVE</span></span>
        </Link>
        <nav className="primary-nav" aria-label="Primary navigation">
          {primaryNavigation.filter(item => item.label !== "Friends" || auth.status !== "disabled").map((item) => (
            <Link key={item.label} to={item.to}
              className={item.label === activePage ? "nav-link active" : "nav-link"}
              aria-current={item.label === activePage ? "page" : undefined}>
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="header-tools"><CommandPalette />
        {auth.status === "disabled" ? <span className="release-label">v0.1 · Preview</span>
          : auth.status === "checking" ? <span className="release-label" role="status">Checking session…</span>
          : <Link className="profile-link" to={auth.status === "guest" ? "/login" : "/account"} state={auth.status === "guest" ? { returnTo: location.pathname + location.search } : undefined}>
              <span className="profile-avatar" aria-hidden="true">{auth.user?.name.slice(0, 1).toUpperCase() ?? "S"}</span>
              {auth.status === "guest" ? "Sign in" : "Account"}
            </Link>}</div>
      </div>
    </header>
  );
}
