import type { Page } from "../../types/navigation";

type NavigationItem =
  | { label: Page; page: Page }
  | { label: "Diary" | "Lists"; page?: never };

const primaryNavigation: NavigationItem[] = [
  { label: "Explore", page: "Explore" },
  { label: "Diary" },
  { label: "Library", page: "Library" },
  { label: "Lists" },
  { label: "About", page: "About" },
];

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
            const page = item.page;
            const isActive = page === activePage;

            return (
              <a
                className={isActive ? "nav-link active" : "nav-link"}
                href={page ? `#${page.toLowerCase()}` : "#"}
                onClick={page ? () => onNavigate(page) : undefined}
                aria-current={isActive ? "page" : undefined}
                key={item.label}
              >
                {item.label}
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
