import { Link } from "react-router-dom";
import type { Page } from "../../types/navigation";

type NavigationItem = { label: Page; to: "/" | "/library" | "/about" };

const primaryNavigation: NavigationItem[] = [
  { label: "Explore", to: "/" },
  { label: "Library", to: "/library" },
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
          {primaryNavigation.map((item) => (
            <Link key={item.label} to={item.to}
              className={item.label === activePage ? "nav-link active" : "nav-link"}
              aria-current={item.label === activePage ? "location" : undefined}>
              {item.label}
            </Link>
          ))}
        </nav>
        <span className="release-label">v0.1 · Preview</span>
      </div>
    </header>
  );
}
