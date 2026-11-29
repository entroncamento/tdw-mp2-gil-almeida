import type { Page } from "../../types/navigation";

const primaryNavigation = ["Explore", "Diary", "Library", "Lists", "About"];

function Wordmark({ onExplore }: { onExplore: () => void }) {
  return (
    <a className="wordmark" href="#explore" aria-label="Rotation home" onClick={onExplore}>
      <span aria-hidden="true" className="wordmark-mark">
        R
      </span>
      <span>ROTATION</span>
    </a>
  );
}

export function AppHeader({
  activePage,
  onNavigate,
}: {
  activePage: Page;
  onNavigate: (page: Page) => void;
}) {
  return (
    <header className="site-header">
      <div className="shell header-inner">
        <Wordmark onExplore={() => onNavigate("Explore")} />
        <nav className="primary-nav" aria-label="Primary navigation">
          {primaryNavigation.map((item) => {
            const isPage = item === "Explore" || item === "Library" || item === "About";
            const isActive = item === activePage;

            return (
              <a
                className={isActive ? "nav-link active" : "nav-link"}
                href={isPage ? `#${item.toLowerCase()}` : "#"}
                onClick={isPage ? () => onNavigate(item as Page) : undefined}
                aria-current={isActive ? "page" : undefined}
                key={item}
              >
                {item}
              </a>
            );
          })}
        </nav>
        <a className="profile-link" href="#">
          <span className="profile-avatar" aria-hidden="true">
            AM
          </span>
          <span className="profile-name">Alex M.</span>
        </a>
      </div>
    </header>
  );
}
