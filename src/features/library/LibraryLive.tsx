import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { queryOptions, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/AuthProvider";
import { AlbumArtwork } from "../catalogue/components/AlbumArtwork";
import { EmptyLibraryState, LibraryRowSkeleton, RequestErrorState } from "../../components/content-states";
import { libraryReturnPath, type AlbumReturnPath } from "../../types/navigation";
import { ActionDialog } from "../../components/ui/ActionDialog";
import { SearchField } from "../catalogue/components/SearchField";
import { useAlbumSearch } from "../catalogue/hooks/useCatalogueQueries";
import { MUSICBRAINZ_PAGE_SIZE, MAX_CATALOGUE_PAGES } from "../catalogue/services/musicbrainz";
import type { LibraryView } from "../../types/library";
import { libraryViewValues, readLibraryFilters, updateParams } from "../../utils/urlFilters";
import { listLibrary, libraryPageSize, isSessionError, type LibraryPage, type LibrarySection } from "./libraryApi";
import { CollectionShelf, ShelfCover } from "./CollectionShelf";
import { RecordActions, RecommendedListen } from "./LibraryActions";
import { WishlistButton } from "./WishlistButton";
import { shelfNeighbourPages, shelfPageOffset } from "./shelfCarousel";

type LiveView = LibraryView | "Ratings";
const sections: Record<LiveView, LibrarySection> = { "To Listen": "wishlist", Listened: "listening", Collection: "collection", Ratings: "ratings" };
const views: LiveView[] = ["To Listen", "Listened", "Collection", "Ratings"];

function collectionPage(userId: number, sort: string, q: string, offset: number) {
  return queryOptions({
    queryKey: ["library", userId, "collection", offset, "all", sort, "", q],
    queryFn: ({ signal }) => listLibrary(userId, "collection", offset, signal, { source: "all", sort, q }),
    staleTime: 10_000,
    retry: false,
  });
}

function LiveShelf({ userId, sort, q, offset, page }: {
  userId: number; sort: string; q: string; offset: number; page: LibraryPage;
}) {
  const [params] = useSearchParams();
  const client = useQueryClient();
  const index = offset + Math.max(0, page.items.findIndex(item => item.key === params.get("copy")));
  const offsets = shelfNeighbourPages(index, page.total, libraryPageSize, offset);
  const neighbours = useQueries({ queries: offsets.map(start => collectionPage(userId, sort, q, start)) });
  const indexed = page.items.map((entry, i) => ({ index: offset + i, entry }));
  const keys = new Set(page.items.map(entry => entry.key));
  neighbours.forEach((result, i) => {
    result.data?.items.forEach((entry, j) => {
      if (keys.has(entry.key)) return;
      keys.add(entry.key);
      indexed.push({ index: offsets[i] + j, entry });
    });
  });
  return <CollectionShelf entries={page.items} pagination={{ offset, total: page.total, indexed,
    async resolve(index) {
      const start = shelfPageOffset(index, libraryPageSize);
      const { items } = await client.fetchQuery(collectionPage(userId, sort, q, start));
      const entry = items[index - start];
      if (!entry) throw new Error("This copy is no longer available. Refresh the collection and try again.");
      return { key: entry.key, offset: start };
    },
  }} actions={entry => <RecordActions userId={userId} entry={entry} section="collection" />} />;
}

function EditionFinder({ close, returnTo }: { close: () => void; returnTo: AlbumReturnPath }) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const results = useAlbumSearch(query, page, Boolean(query));
  return <ActionDialog title="Add edition" onClose={close}>
    <SearchField value={query} help="Find an album, then choose its edition." onSubmit={value => { setQuery(value.trim()); setPage(1); }} />
    {query && (results.isPending ? <p role="status">Searching catalogue…</p> : results.isError
      ? <RequestErrorState title="Search unavailable" message={results.error.message} onRetry={() => void results.refetch()} />
      : results.data.items.length ? <ul className="edition-finder-results">{results.data.items.map(album => (
        <li key={album.id}><Link to={`/albums/${album.id}`} state={{ returnTo, previewAlbum: album, chooseEdition: true }}>
          <AlbumArtwork album={album} /><span><strong>{album.title}</strong><small>{album.artist}</small></span><span aria-hidden="true">→</span>
        </Link></li>
      ))}</ul> : <p>No albums found.</p>)}
    {results.data && (page > 1 || results.data.total > page * MUSICBRAINZ_PAGE_SIZE) && <div className="edition-pagination">
      <button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
      <span>Page {page}</span>
      <button type="button" disabled={page >= MAX_CATALOGUE_PAGES || page * MUSICBRAINZ_PAGE_SIZE >= results.data.total} onClick={() => setPage(page + 1)}>Next</button>
    </div>}
  </ActionDialog>;
}

export function LibraryLive() {
  const auth = useAuth();
  if (!auth.user) return null;
  return <LibraryForUser key={auth.user.id} userId={auth.user.id} />;
}
function LibraryForUser({ userId }: { userId: number }) {
  const auth = useAuth();
  const [params, setParams] = useSearchParams();
  const activeView: LiveView = !params.has("view") ? "Collection" : params.get("view") === "ratings" ? "Ratings" : readLibraryFilters(params).activeView;
  const section = sections[activeView];
  const shelf = section === "collection" && params.get("layout") !== "list";
  const raw = params.get("offset") ?? "0";
  const requestedOffset = /^\d+$/.test(raw) && Number(raw) <= (section === "collection" ? 2_147_483_647 : 10_000) ? Number(raw) : 0;
  const offset = shelf ? shelfPageOffset(requestedOffset, libraryPageSize) : requestedOffset;
  const source = (section === "wishlist" || section === "listening") && ["self", "friend"].includes(params.get("source") ?? "") ? params.get("source")! : "all";
  const friend = source === "friend" ? (params.get("friend") ?? "").slice(0, 255) : "";
  const sort = params.get("sort") === "oldest" ? "oldest" : (section === "wishlist" || section === "ratings") && params.get("sort") === "rating" ? "rating" : "newest";
  const q = section === "collection" ? (params.get("collectionQuery") ?? "").trim().slice(0, 120) : "";
  const [adding, setAdding] = useState(false);
  const result = useQuery({ ...(shelf ? collectionPage(userId, sort, q, offset) : {
    queryKey: ["library", userId, section, offset, source, sort, friend, q],
    queryFn: ({ signal }: { signal: AbortSignal }) => listLibrary(userId, section, offset, signal, { source, sort, friend, q }),
    retry: false, staleTime: 0, gcTime: 0,
  }), enabled: !auth.busy });
  function go(view: LiveView, next = 0) {
    setParams(updateParams(params, { view: view === "Ratings" ? "ratings" : libraryViewValues[view], offset: next ? String(next) : null, layout: view === "Collection" ? params.get("layout") : null, copy: null, shelfOrder: view === "Collection" ? params.get("shelfOrder") : null, source: view === activeView && source !== "all" ? source : null, friend: view === activeView && friend ? friend : null, sort: view === activeView && sort !== "newest" ? sort : null, collectionQuery: view === "Collection" ? params.get("collectionQuery") : null }));
  }
  return <main className={shelf ? "library-page prototype-library prototype-library-shelf" : "library-page prototype-library"}>
    <div className="shell prototype-library-console">
      <div className="prototype-library-head"><h1 id="library-title">Library</h1>
        {result.isSuccess && !auth.busy && <span>{result.data.total} {section === "collection" ? "editions" : "records"}</span>}
        <label className="prototype-library-views"><span className="sr-only">Library view</span>
          <select value={activeView} onChange={event => {
            const view = views.find(item => item === event.currentTarget.value);
            if (view) go(view);
          }}>{views.map(view => <option key={view}>{view}</option>)}</select>
        </label>
      </div>
      <div className="prototype-library-tools">
        {section === "collection" && <form className="prototype-library-search" key={q} onSubmit={event => {
          event.preventDefault();
          const search = String(new FormData(event.currentTarget).get("collectionQuery") ?? "").trim();
          setParams(updateParams(params, { collectionQuery: search || null, offset: null, copy: null }));
        }}>
          <label><span className="sr-only">Search collection</span><input name="collectionQuery" type="search" defaultValue={q} maxLength={120} placeholder="Search collection" /></label>
          <button type="submit" className="text-action">Search</button>
          {q && <button className="text-action" type="button" onClick={() => setParams(updateParams(params, { collectionQuery: null, offset: null, copy: null }))}>Clear</button>}
        </form>}
        <div className="archive-controls">{(section === "wishlist" || section === "listening") && <label>Source<select value={source} onChange={event => setParams(updateParams(params, { source: event.currentTarget.value === "all" ? null : event.currentTarget.value, friend: null, offset: null }))}><option value="all">All</option><option value="self">Added by me</option><option value="friend">Recommended by friends</option></select></label>}{source === "friend" && <form key={friend} onSubmit={event => { event.preventDefault(); const value = String(new FormData(event.currentTarget).get("friend") ?? "").trim(); setParams(updateParams(params, { friend: value || null, offset: null })); }}><label>Friend (display name)<input name="friend" defaultValue={friend} maxLength={255} /></label><button className="auth-secondary" type="submit">Filter</button></form>}<label>Sort<select value={sort} onChange={event => setParams(updateParams(params, { sort: event.currentTarget.value === "newest" ? null : event.currentTarget.value, offset: null, copy: null }))}><option value="newest">Newest first</option><option value="oldest">Oldest first</option>{(section === "wishlist" || section === "ratings") && <option value="rating">Highest rated</option>}</select></label>{section === "collection" && <div className="view-toggle" role="group" aria-label="Collection layout"><button type="button" aria-pressed={shelf} onClick={() => setParams(updateParams(params, { layout: null }))}>Shelf</button><button type="button" aria-pressed={!shelf} onClick={() => setParams(updateParams(params, { layout: "list" }))}>List</button></div>}</div>
        {section === "collection" && <button className="text-action prototype-add-edition" type="button" onClick={() => setAdding(true)}>+ Add edition</button>}
      </div>
    </div>
    {adding && <EditionFinder close={() => setAdding(false)} returnTo={libraryReturnPath("?" + params)} />}
    <section className={shelf ? "library-results prototype-shelf-results" : "shell library-results"} aria-label="Library records">
      {auth.busy || result.isPending ? <LibraryRowSkeleton /> : result.isError ? <RequestErrorState title="Library unavailable" message={result.error.message} onRetry={() => { if (isSessionError(result.error)) void auth.refresh(); else void result.refetch(); }} /> : <>
        {result.data.items.length ? shelf ? <LiveShelf key={`${sort}:${q}`} userId={userId} sort={sort} q={q} offset={offset} page={result.data} /> : <ol className="library-list">{result.data.items.map(entry => {
          const to = `/albums/${entry.album.id}`;
          const state = { returnTo: libraryReturnPath(`?${params.toString()}`), collectionEdition: section === "collection" ? entry.edition?.id : undefined };
          return <li className="library-row live-library-row" key={entry.key}>
            <Link className="library-artwork" to={to} state={state} aria-label={`Open ${entry.album.title}`}>{section === "collection"
              ? <ShelfCover key={entry.edition?.id} album={entry.album} editionId={entry.edition?.id} />
              : <AlbumArtwork album={entry.album} />}</Link>
            <div className="library-album"><h2><Link to={to} state={state}>{entry.album.title}</Link></h2><p>{entry.album.artist}</p><p>{entry.detail}</p>{entry.acquiredOn && <p>Acquired {entry.acquiredOn}</p>}{entry.notes && <p className="copy-notes">{entry.notes}</p>}</div>
            <time className="library-date" dateTime={entry.date}><span>{section === "listening" ? "Listened" : section === "ratings" ? "Updated" : "Date added"}</span>{new Date(entry.date).toLocaleDateString("en-GB")}</time>
            {section === "wishlist" ? <div><WishlistButton mbid={String(entry.album.id)} initialSaved />{entry.recommendationId && <RecommendedListen userId={userId} recommendationId={entry.recommendationId}/>}</div> : <RecordActions userId={userId} entry={entry} section={section} />}
          </li>;
        })}</ol> : q ? <div className="content-state"><h2>No matching editions</h2><p>Try a different title, artist or catalogue number.</p></div> : offset ? <p>No records on this page.</p> : activeView === "Ratings" ? <div className="content-state library-empty"><h2>No rated albums yet.</h2><p>Open a record and choose a rating from 1 to 10.</p><Link className="auth-secondary" to="/">Find a record →</Link></div> : <><EmptyLibraryState view={activeView} sourceFiltered={source !== "all"} onResetSource={() => setParams(updateParams(params, { source: null, friend: null, offset: null }))}/><div className="empty-next"><Link className="auth-secondary" to="/">Explore records →</Link></div></>}
        {(offset > 0 || result.data.nextOffset !== null) && <div className="edition-pagination"><button type="button" disabled={!offset} onClick={() => go(activeView, Math.max(0, offset - libraryPageSize))}>Previous</button><span>{result.data.items.length ? `${offset + 1}–${offset + result.data.items.length}` : "0"} of {result.data.total}</span><button type="button" disabled={result.data.nextOffset === null} onClick={() => { if (result.data.nextOffset !== null) go(activeView, result.data.nextOffset); }}>Next</button></div>}
      </>}
    </section>
  </main>;
}
