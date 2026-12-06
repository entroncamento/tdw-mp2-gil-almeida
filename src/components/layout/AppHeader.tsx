import { useQuery } from "@tanstack/react-query";
import { unreadSocial } from "../../features/library/socialApi";
import { ProfileAvatar } from "../../features/profile/ProfileAvatar";
import { CommandPalette } from "./CommandPalette";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../../features/auth/AuthProvider";
import type { Page } from "../../types/navigation";

type NavigationItem = { label: Page; to: "/" | "/library" };

const primaryNavigation: NavigationItem[] = [
  { label: "Library", to: "/library" },
  { label: "Explore", to: "/" },
];

export function AppHeader({ activePage }: { activePage?: Page }) {
  const auth = useAuth();
  const location = useLocation();
  const userId = auth.user?.id;
  const unread = useQuery({
    queryKey: ["library", userId, "social", "unread"],
    queryFn: ({ signal }) => unreadSocial(userId!, signal),
    enabled: userId !== undefined && !auth.busy,
    refetchInterval: 15000,
  });
  return (
    <header className="site-header prototype-header">
      <div className="shell header-inner">
        <Link className="wordmark" to="/" aria-label="spine. home">
          <svg className="index-symbol" aria-hidden="true" viewBox="0 0 160 100" fill="currentColor">
            <path d="M7 19 68 7l7 76-60 10Z M69 7h17v79H73Z" />
            <path fillRule="evenodd" d="m87 12 66 7-8 71-59-8Zm31 24c-12-1-22 7-23 19s7 22 19 23 22-7 23-19-7-22-19-23Zm-2 14a8 8 0 1 0-2 16 8 8 0 0 0 2-16Z" />
            <path d="m18 27 39-8 4 50-39 7Z M76 15l5-1 5 64-6 1Z" fill="var(--header-bg)" />
          </svg>
          <span className="index-wordmark">SPINE</span>
        </Link>
        <nav className="primary-nav" aria-label="Primary navigation">
          {primaryNavigation.map((item) => (
            <Link key={item.label} to={item.to}
              className={item.label === activePage ? "nav-link active" : "nav-link"}
              aria-current={item.label === activePage ? "page" : undefined}>
              {item.label}
            </Link>
          ))}
          {auth.status !== "disabled" && <Link to="/archive" className={location.pathname === "/archive" ? "nav-link active" : "nav-link"} aria-current={location.pathname === "/archive" ? "page" : undefined}>Archive</Link>}
        </nav>
        <div className="header-tools"><CommandPalette />
        {auth.status === "disabled" ? <span className="release-label">v0.1 · Preview</span>
          : auth.status === "checking" ? <span className="release-label" role="status">Checking session…</span>
          : <Link className="profile-link" aria-label={auth.status === "guest" ? "Sign in" : auth.user ? "Profile" : "Account"} aria-current={location.pathname === "/profile" ? "page" : undefined} to={auth.status === "guest" ? "/login" : auth.user ? "/profile" : "/account"} state={auth.status === "guest" ? { returnTo: location.pathname + location.search } : undefined}>
              <span className="header-action-label">{auth.status === "guest" ? "Sign in" : auth.user ? "Profile" : "Account"}</span>
              <ProfileAvatar className="profile-avatar" name={auth.user?.name ?? ""} preset={auth.user?.avatar_preset} />
            </Link>}
          <details className="header-more" onClick={event => {
            if (event.target instanceof Element && event.target.closest("a")) event.currentTarget.open = false;
          }}>
            <summary aria-label={unread.data ? "More navigation, unread social activity" : "More navigation"}>{unread.data && <span className="social-unread-dot" aria-hidden="true" />}···</summary>
            <nav aria-label="More navigation">
              {auth.status !== "disabled" && <Link to="/friends">Friends</Link>}
              <Link to="/about">About</Link>
              {auth.user && <Link to="/account"><ProfileAvatar className="social-avatar" name={auth.user.name} preset={auth.user.avatar_preset} />Account</Link>}
            </nav>
          </details>
        </div>
      </div>
    </header>
  );
}
