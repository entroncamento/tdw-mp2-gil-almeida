import { Link } from "react-router-dom";
import { useAuth } from "../../features/auth/AuthProvider";
import type { Page } from "../../types/navigation";

type NavigationItem = { label: Page; to: "/" | "/library" | "/about" };

const primaryNavigation: NavigationItem[] = [
  { label: "Explore", to: "/" },
  { label: "Library", to: "/library" },
  { label: "About", to: "/about" },
];

export function AppHeader({ activePage }: { activePage?: Page }) {
  const auth = useAuth();
  return (
    <header className="site-header">
      <div className="shell header-inner">
        <Link className="wordmark" to="/" aria-label="Rotation home">
          <span aria-hidden="true" className="wordmark-mark">R</span>
          <span>ROTATION</span>
        </Link>
        <nav className="primary-nav" aria-label="Primary navigation">
          {primaryNavigation.map((item) => (
            <Link key={item.label} to={item.to}
              className={item.label === activePage ? "nav-link active" : "nav-link"}
              aria-current={item.label === activePage ? "location" : undefined}>
              {item.label}
            </Link>
          ))}
          {auth.status !== "disabled" && <Link to="/friends" className={activePage === "Friends" ? "nav-link active" : "nav-link"} aria-current={activePage === "Friends" ? "location" : undefined}>Friends</Link>}
        </nav>
        {auth.status === "disabled" ? <span className="release-label">v0.1 · Preview</span>
          : auth.status === "checking" ? <span className="release-label" role="status">Checking session…</span>
          : <Link className="profile-link" to={auth.status === "guest" ? "/login" : "/account"}>
              <span className="profile-avatar" aria-hidden="true">{auth.user?.name.slice(0, 1).toUpperCase() ?? "R"}</span>
              {auth.status === "guest" ? "Sign in" : "Account"}
            </Link>}
      </div>
    </header>
  );
}
