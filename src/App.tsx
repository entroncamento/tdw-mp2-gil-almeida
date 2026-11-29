import { useEffect, useMemo, useState } from "react";
import {
  EmptyLibraryState,
  EmptySearchResults,
  MissingArtwork,
  UnavailableMetadata,
} from "./components/content-states";
import { albumDetails, albums, type Album, type AlbumDetails } from "./data/albums";
import {
  libraryEntries,
  type LibraryEntry,
  type LibrarySource,
  type LibraryView,
} from "./data/library";

type Page = "Explore" | "Library" | "About";

const primaryNavigation = ["Explore", "Diary", "Library", "Lists", "About"];
const exploreNavigation = ["Albums", "Artists", "Genres", "Labels"];
const libraryViews: LibraryView[] = ["To Listen", "Listened", "Collection"];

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

function AppHeader({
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

function SearchField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="search-field">
      <label htmlFor="album-search">Search the archive</label>
      <div className="search-control">
        <input
          id="album-search"
          type="search"
          placeholder="Album, artist, label…"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        <kbd>/</kbd>
      </div>
    </div>
  );
}

function Artwork({ album }: { album: Album }) {
  if (!album.artwork) {
    return <MissingArtwork albumTitle={album.title} catalogue={album.catalogue} />;
  }

  return (
    <div
      className={`artwork artwork-${album.artwork}`}
      role="img"
      aria-label={`Artwork for ${album.title} by ${album.artist}`}
    >
      {album.artwork === "orbit" && <span className="orbit-disc" />}
      {album.artwork === "field" && <span className="field-type">ML</span>}
      {album.artwork === "blueprint" && <span className="blueprint-type">HORIZON</span>}
      {album.artwork === "blocks" && <span className="blocks-type">LP 02</span>}
      {album.artwork === "sun" && <span className="sun-disc" />}
      {album.artwork === "type" && (
        <span className="type-cover">
          NO
          <br />
          FIXED
          <br />
          POINT
        </span>
      )}
      {album.artwork === "portrait" && <span className="portrait-shape" />}
      {album.artwork === "waves" && <span className="waves-label">SEVEN WAVES</span>}
      {album.artwork === "green" && <span className="green-mark">N</span>}
      {album.artwork === "paper" && <span className="paper-title">Tender Forms</span>}
    </div>
  );
}

function AlbumCard({ album, onOpen }: { album: Album; onOpen: (album: Album) => void }) {
  return (
    <article className="album-card">
      <a
        href={`#album-${album.id}`}
        className="artwork-link"
        aria-label={`View ${album.title} by ${album.artist}`}
        onClick={() => onOpen(album)}
      >
        <Artwork album={album} />
      </a>
      <div className="album-info">
        <h2>
          <a href={`#album-${album.id}`} onClick={() => onOpen(album)}>
            {album.title}
          </a>
        </h2>
        <p>{album.artist}</p>
        <time dateTime={`${album.year}`}>{album.year}</time>
      </div>
    </article>
  );
}

function MetadataList({ album, details }: { album: Album; details: AlbumDetails }) {
  return (
    <dl className="metadata-list">
      <div>
        <dt>Original release</dt>
        <dd>
          <time dateTime={`${album.year}`}>{album.year}</time>
        </dd>
      </div>
      <div>
        <dt>Type</dt>
        <dd>{details.type}</dd>
      </div>
      <div>
        <dt>Genres</dt>
        <dd>
          {details.genres.length ? (
            details.genres.join(", ")
          ) : (
            <UnavailableMetadata text="Not catalogued" />
          )}
        </dd>
      </div>
      <div>
        <dt>Catalogue no.</dt>
        <dd>ROT—{album.catalogue}</dd>
      </div>
    </dl>
  );
}

function Tracklist({ details }: { details: AlbumDetails }) {
  return (
    <section className="tracklist-section" aria-labelledby="tracklist-heading">
      <div className="detail-section-heading">
        <h2 id="tracklist-heading">Tracklist</h2>
        {details.tracks && <span>{details.tracks.length} tracks</span>}
      </div>
      {details.tracks?.length ? (
        <ol className="tracklist">
          {details.tracks.map((track) => (
            <li key={track.number}>
              <span className="track-number">{String(track.number).padStart(2, "0")}</span>
              <span className="track-title">{track.title}</span>
              <time className={!track.duration ? "unavailable" : undefined}>
                {track.duration ?? "—:—"}
              </time>
            </li>
          ))}
        </ol>
      ) : (
        <p className="tracklist-unavailable">
          Track information is not available for this release.
        </p>
      )}
    </section>
  );
}

function RelatedReleases({
  details,
  onOpen,
}: {
  details: AlbumDetails;
  onOpen: (album: Album) => void;
}) {
  const relatedAlbums = details.relatedAlbumIds
    .map((id) => albums.find((album) => album.id === id))
    .filter((album): album is Album => Boolean(album));

  if (!relatedAlbums.length) return null;

  return (
    <section className="related-section" aria-labelledby="related-heading">
      <div className="detail-section-heading">
        <h2 id="related-heading">Related releases</h2>
        <span>From the archive</span>
      </div>
      <div className="related-grid">
        {relatedAlbums.map((album) => (
          <AlbumCard album={album} onOpen={onOpen} key={album.id} />
        ))}
      </div>
    </section>
  );
}

function AlbumDetail({
  album,
  onBack,
  onOpen,
  backLabel,
}: {
  album: Album;
  onBack: () => void;
  onOpen: (album: Album) => void;
  backLabel: Page;
}) {
  const [queued, setQueued] = useState(false);
  const details: AlbumDetails = albumDetails[album.id] ?? {
    albumId: album.id,
    type: "Album",
    genres: [],
    relatedAlbumIds: albums
      .filter((candidate) => candidate.id !== album.id)
      .slice(0, 3)
      .map((candidate) => candidate.id),
  };

  useEffect(() => setQueued(false), [album.id]);

  return (
    <main className="album-detail">
      <div className="shell">
        <nav className="breadcrumbs" aria-label="Breadcrumb">
          <a href={`#${backLabel.toLowerCase()}`} onClick={onBack}>
            {backLabel}
          </a>
          <span aria-hidden="true">/</span>
          <span>Albums</span>
          <span aria-hidden="true">/</span>
          <span aria-current="page">ROT—{album.catalogue}</span>
        </nav>

        <article className="detail-layout">
          <div className="detail-artwork">
            <Artwork album={album} />
          </div>
          <div className="detail-content">
            <header className="detail-header">
              <p className="eyebrow">ALBUM / ROT—{album.catalogue}</p>
              <h1>{album.title}</h1>
              <p className="detail-artist">{album.artist}</p>
            </header>
            <MetadataList album={album} details={details} />
            <button
              className="queue-button"
              type="button"
              onClick={() => setQueued((current) => !current)}
              aria-pressed={queued}
            >
              {queued ? "Added to listening queue" : "Add to listening queue"}
              <span aria-hidden="true">{queued ? "Added" : "+"}</span>
            </button>
            <Tracklist details={details} />
          </div>
        </article>

        <RelatedReleases details={details} onOpen={onOpen} />
      </div>
    </main>
  );
}

function LibraryRow({
  entry,
  album,
  onOpen,
}: {
  entry: LibraryEntry;
  album: Album;
  onOpen: (album: Album) => void;
}) {
  const dateLabel = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(`${entry.dateAdded}T12:00:00`));

  return (
    <li className="library-row">
      <a
        className="library-artwork"
        href={`#album-${album.id}`}
        onClick={() => onOpen(album)}
        aria-label={`View ${album.title} by ${album.artist}`}
      >
        <Artwork album={album} />
      </a>
      <div className="library-album">
        <h2>
          <a href={`#album-${album.id}`} onClick={() => onOpen(album)}>
            {album.title}
          </a>
        </h2>
        <p>{album.artist}</p>
        {entry.view === "To Listen" && (
          <span className="source-label">
            {entry.source === "friend" ? `Recommended by ${entry.recommendedBy}` : "Saved by you"}
          </span>
        )}
      </div>
      <time className="library-date" dateTime={entry.dateAdded}>
        <span>Date added</span>
        {dateLabel}
      </time>
      <p className="library-status">
        <span>Status</span>
        {entry.status}
      </p>
      <a
        className="library-open"
        href={`#album-${album.id}`}
        onClick={() => onOpen(album)}
        aria-label={`Open ${album.title}`}
      >
        View
      </a>
    </li>
  );
}

function LibraryPage({ onOpen }: { onOpen: (album: Album) => void }) {
  const [activeView, setActiveView] = useState<LibraryView>("To Listen");
  const [source, setSource] = useState<"all" | LibrarySource>("all");
  const [sortOrder, setSortOrder] = useState("Newest added");

  const entries = useMemo(() => {
    const filtered = libraryEntries.filter(
      (entry) =>
        entry.view === activeView &&
        (activeView !== "To Listen" || source === "all" || entry.source === source),
    );

    return [...filtered].sort((a, b) => {
      if (sortOrder === "Oldest added") return a.dateAdded.localeCompare(b.dateAdded);
      if (sortOrder === "Album A–Z") {
        const albumA = albums.find((album) => album.id === a.albumId)?.title ?? "";
        const albumB = albums.find((album) => album.id === b.albumId)?.title ?? "";
        return albumA.localeCompare(albumB);
      }
      return b.dateAdded.localeCompare(a.dateAdded);
    });
  }, [activeView, source, sortOrder]);

  return (
    <main className="library-page">
      <section className="shell library-intro" aria-labelledby="library-title">
        <p className="eyebrow">PERSONAL ARCHIVE / LIBRARY</p>
        <h1 id="library-title">Your library</h1>
        <p className="intro-copy">
          Records saved for later, listening history and physical releases in one place.
        </p>
        <div className="library-tabs" role="tablist" aria-label="Library views">
          {libraryViews.map((view) => {
            const count = libraryEntries.filter((entry) => entry.view === view).length;
            return (
              <button
                type="button"
                role="tab"
                aria-selected={activeView === view}
                onClick={() => {
                  setActiveView(view);
                  setSource("all");
                }}
                key={view}
              >
                {view}
                <span>{String(count).padStart(2, "0")}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="shell library-results" aria-labelledby="library-results-heading">
        <div className="library-toolbar">
          <p id="library-results-heading">
            <strong>{entries.length}</strong> {entries.length === 1 ? "release" : "releases"}
          </p>
          <div className="library-filters">
            {activeView === "To Listen" && (
              <label className="sort-control">
                <span>Source</span>
                <select
                  value={source}
                  onChange={(event) => setSource(event.target.value as "all" | LibrarySource)}
                >
                  <option value="all">All sources</option>
                  <option value="self">Saved by me</option>
                  <option value="friend">From friends</option>
                </select>
              </label>
            )}
            <label className="sort-control">
              <span>Sort by</span>
              <select value={sortOrder} onChange={(event) => setSortOrder(event.target.value)}>
                <option>Newest added</option>
                <option>Oldest added</option>
                <option>Album A–Z</option>
              </select>
            </label>
          </div>
        </div>

        {entries.length ? (
          <ol className="library-list">
            {entries.map((entry) => {
              const album = albums.find((candidate) => candidate.id === entry.albumId);
              return album ? (
                <LibraryRow entry={entry} album={album} onOpen={onOpen} key={entry.id} />
              ) : null;
            })}
          </ol>
        ) : (
          <EmptyLibraryState
            view={activeView}
            sourceFiltered={activeView === "To Listen" && source !== "all"}
            onResetSource={() => setSource("all")}
          />
        )}
      </section>
    </main>
  );
}

function AboutPage() {
  return (
    <main className="about-page">
      <article className="shell about-content" aria-labelledby="about-title">
        <header className="about-header">
          <p className="eyebrow">ABOUT ROTATION</p>
          <h1 id="about-title">Music worth returning to.</h1>
          <p className="about-introduction">
            Rotation is an independent music discovery and personal record archive built around
            albums, meaningful listening and recommendations between friends.
          </p>
        </header>

        <section className="about-section" aria-labelledby="purpose-heading">
          <h2 id="purpose-heading">Purpose</h2>
          <div className="about-copy">
            <p>
              Rotation provides a quiet place to find records, remember what you have heard and keep
              track of the music you own. It favours considered listening over an endless stream of
              content.
            </p>
            <p>
              The archive is organised around releases and the context that makes them useful:
              artists, dates, genres, tracklists, personal history and recommendations from people
              you know.
            </p>
          </div>
        </section>

        <section className="about-section" aria-labelledby="concepts-heading">
          <h2 id="concepts-heading">Core concepts</h2>
          <ol className="concept-list">
            <li>
              <span>01</span>
              <div>
                <h3>Discovery</h3>
                <p>
                  Browse albums across artists, genres and labels, with enough information to decide
                  what deserves a listen.
                </p>
              </div>
            </li>
            <li>
              <span>02</span>
              <div>
                <h3>Personal archive</h3>
                <p>
                  Keep a practical record of what you plan to hear, what you have listened to and
                  the physical releases in your collection.
                </p>
              </div>
            </li>
            <li>
              <span>03</span>
              <div>
                <h3>Social recommendations</h3>
                <p>
                  Share records directly with friends and retain the human context behind each
                  recommendation.
                </p>
              </div>
            </li>
          </ol>
        </section>

        <section className="about-section project-section" aria-labelledby="project-heading">
          <h2 id="project-heading">Project information</h2>
          <dl className="project-information">
            <div>
              <dt>Project</dt>
              <dd>Rotation</dd>
            </div>
            <div>
              <dt>Type</dt>
              <dd>Independent music archive</dd>
            </div>
            <div>
              <dt>Focus</dt>
              <dd>Album discovery, listening history and physical collections</dd>
            </div>
            <div>
              <dt>Principle</dt>
              <dd>Music first, interface second</dd>
            </div>
          </dl>
        </section>
      </article>
    </main>
  );
}

function Pagination() {
  return (
    <nav className="pagination" aria-label="Album results pages">
      <button type="button" disabled>
        Previous
      </button>
      <div className="page-numbers">
        <a href="#" aria-current="page">
          1
        </a>
        <a href="#">2</a>
        <a href="#">3</a>
        <span aria-hidden="true">…</span>
        <a href="#">48</a>
      </div>
      <button type="button">Next</button>
    </nav>
  );
}

export default function App() {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("Recently added");
  const [selectedAlbum, setSelectedAlbum] = useState<Album | null>(null);
  const [page, setPage] = useState<Page>("Explore");

  const openAlbum = (album: Album) => {
    setSelectedAlbum(album);
    window.scrollTo({ top: 0, behavior: "auto" });
  };

  const openPage = (nextPage: Page) => {
    setSelectedAlbum(null);
    setPage(nextPage);
    window.scrollTo({ top: 0, behavior: "auto" });
  };

  const visibleAlbums = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const filtered = normalized
      ? albums.filter(({ title, artist }) =>
          `${title} ${artist}`.toLowerCase().includes(normalized),
        )
      : albums;

    if (sort === "Release year") return [...filtered].sort((a, b) => b.year - a.year);
    if (sort === "Artist A–Z")
      return [...filtered].sort((a, b) => a.artist.localeCompare(b.artist));
    return filtered;
  }, [query, sort]);

  return (
    <div className="app">
      <AppHeader activePage={page} onNavigate={openPage} />
      {selectedAlbum ? (
        <AlbumDetail
          album={selectedAlbum}
          onBack={() => openPage(page)}
          onOpen={openAlbum}
          backLabel={page}
        />
      ) : page === "Library" ? (
        <LibraryPage onOpen={openAlbum} />
      ) : page === "About" ? (
        <AboutPage />
      ) : (
        <main>
          <section className="shell page-intro" aria-labelledby="page-title">
            <div className="title-row">
              <div>
                <p className="eyebrow">CATALOGUE / 001</p>
                <h1 id="page-title">Explore albums</h1>
                <p className="intro-copy">
                  New releases, overlooked records and recent additions to the archive.
                </p>
              </div>
              <SearchField value={query} onChange={setQuery} />
            </div>
            <nav className="section-nav" aria-label="Explore categories">
              {exploreNavigation.map((item) => (
                <a
                  href="#"
                  className={item === "Albums" ? "active" : undefined}
                  aria-current={item === "Albums" ? "page" : undefined}
                  key={item}
                >
                  {item}
                </a>
              ))}
            </nav>
          </section>

          <section className="shell results" aria-labelledby="results-heading">
            <div className="results-toolbar">
              <p id="results-heading">
                <strong>{visibleAlbums.length ? `1–${visibleAlbums.length}` : "0"}</strong> of{" "}
                <span>{query ? visibleAlbums.length : "1,204"} albums</span>
              </p>
              <label className="sort-control">
                <span>Sort by</span>
                <select value={sort} onChange={(event) => setSort(event.target.value)}>
                  <option>Recently added</option>
                  <option>Release year</option>
                  <option>Artist A–Z</option>
                </select>
              </label>
            </div>

            {visibleAlbums.length ? (
              <div className="album-grid">
                {visibleAlbums.map((album) => (
                  <AlbumCard album={album} onOpen={openAlbum} key={album.id} />
                ))}
              </div>
            ) : (
              <EmptySearchResults query={query} onClear={() => setQuery("")} />
            )}
            <Pagination />
          </section>
        </main>
      )}
      <footer className="site-footer">
        <div className="shell footer-inner">
          <p>Rotation — a personal music archive</p>
          <p>CATALOGUE UPDATED 24.05.25</p>
        </div>
      </footer>
    </div>
  );
}
