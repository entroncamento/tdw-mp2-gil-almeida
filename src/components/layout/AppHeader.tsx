import { Link } from "react-router-dom";
import type { Page } from "../../types/navigation";

type NavigationItem =
  | { label: Page; to: "/" | "/library" | "/about" }
  | { label: "Diary" | "Lists"; to?: never };

const primaryNavigation: NavigationItem[] = [
  { label: "Explore", to: "/" },
  { label: "Diary" },
  { label: "Library", to: "/library" },
  { label: "Lists" },
  { label: "About", to: "/about" },
];

export function AppHeader({ activePage }: { activePage?: Page }) {
  return (
    <header className="site-header">
      <div className="shell header-inner">
        <Link className="wordmark" to="/" aria-label="Rotation home">
          <span aria-hidden="true" className="wordmark-mark">R</span>
          <span>ROTATION</span>
        </Link>
        <nav className="primary-nav" aria-label="Primary navigation">
          {primaryNavigation.map((item) => item.to ? (
            <Link key={item.label} to={item.to}
              className={item.label === activePage ? "nav-link active" : "nav-link"}
              aria-current={item.label === activePage ? "location" : undefined}>
              {item.label}
            </Link>
          ) : (
            <span className="nav-link" key={item.label} aria-disabled="true" title="Coming later">{item.label}</span>
          ))}
        </nav>
        <span className="profile-link" title="Preview profile">
          <span className="profile-avatar" aria-hidden="true">AM</span>
          <span className="profile-name">Alex M.</span>
        </span>
      </div>
    </header>
  );
}
