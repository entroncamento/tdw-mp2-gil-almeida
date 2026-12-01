import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../auth/AuthProvider";
import { AlbumArtwork } from "../catalogue/components/AlbumArtwork";
import { EmptyLibraryState, LibraryRowSkeleton, RequestErrorState } from "../../components/content-states";
import { libraryReturnPath } from "../../types/navigation";
import type { LibraryView } from "../../types/library";
import { libraryViewValues, readLibraryFilters, updateParams } from "../../utils/urlFilters";
import { listLibrary, libraryPageSize, isSessionError, type LibrarySection } from "./libraryApi";
import { CollectionShelf } from "./CollectionShelf";
import { RecordActions, RecommendedListen } from "./LibraryActions";
import { WishlistButton } from "./WishlistButton";

type LiveView = LibraryView | "Ratings";
const sections: Record<LiveView, LibrarySection> = { "To Listen": "wishlist", Listened: "listening", Collection: "collection", Ratings: "ratings" };
const views: LiveView[] = ["To Listen", "Listened", "Collection", "Ratings"];

export function LibraryLive() {
  const auth = useAuth();
  if (!auth.user) return null;
  return <LibraryForUser key={auth.user.id} userId={auth.user.id} />;
}
function LibraryForUser({ userId }: { userId: number }) {
  const auth = useAuth();
  const [params, setParams] = useSearchParams();
  const activeView: LiveView = params.get("view") === "ratings" ? "Ratings" : readLibraryFilters(params).activeView;
  const raw = params.get("offset") ?? "0";
  const offset = /^\d+$/.test(raw) && Number(raw) <= 10000 ? Number(raw) : 0;
  const section = sections[activeView];
  const shelf = section === "collection" && params.get("layout") !== "list";
  const source = (section === "wishlist" || section === "listening") && ["self", "friend"].includes(params.get("source") ?? "") ? params.get("source")! : "all";
  const friend = source === "friend" ? (params.get("friend") ?? "").slice(0, 255) : "";
  const sort = params.get("sort") === "oldest" ? "oldest" : (section === "wishlist" || section === "ratings") && params.get("sort") === "rating" ? "rating" : "newest";
  const result = useQuery({ queryKey: ["library", userId, section, offset, source, sort, friend], queryFn: ({ signal }) => listLibrary(userId, section, offset, signal, { source, sort, friend }), enabled: !auth.busy, retry: false, staleTime: 0, gcTime: 0 });
  function go(view: LiveView, next = 0) {
    setParams(updateParams(params, { view: view === "To Listen" ? null : view === "Ratings" ? "ratings" : libraryViewValues[view], offset: next ? String(next) : null, layout: view === "Collection" ? params.get("layout") : null, source: view === activeView && source !== "all" ? source : null, friend: view === activeView && friend ? friend : null, sort: view === activeView && sort !== "newest" ? sort : null }));
  }
  return <main className="library-page">
    <section className="shell library-intro" aria-labelledby="library-title">
      <p className="eyebrow">PERSONAL ARCHIVE / LIBRARY</p><h1 id="library-title">Your library.</h1>
      <p className="intro-copy">Records you mean to hear, remember, rate and keep.</p>
      <div className="library-tabs" role="group" aria-label="Library views">{views.map(view => <button key={view} type="button" aria-pressed={activeView === view} onClick={() => go(view)}>{view}</button>)}</div>
    </section>
    <section className="shell library-results" aria-label="Library records">
      <div className="library-toolbar"><p>{result.isSuccess && !auth.busy ? <><strong>{result.data.total}</strong> records</> : "Personal archive"}</p><div className="archive-controls">{(section === "wishlist" || section === "listening") && <label>Source<select value={source} onChange={event => setParams(updateParams(params, { source: event.currentTarget.value === "all" ? null : event.currentTarget.value, friend: null, offset: null }))}><option value="all">All</option><option value="self">Added by me</option><option value="friend">Recommended by friends</option></select></label>}{source === "friend" && <form key={friend} onSubmit={event => { event.preventDefault(); const value = String(new FormData(event.currentTarget).get("friend") ?? "").trim(); setParams(updateParams(params, { friend: value || null, offset: null })); }}><label>Friend (display name)<input name="friend" defaultValue={friend} maxLength={255} /></label><button className="auth-secondary" type="submit">Filter</button></form>}<label>Sort<select value={sort} onChange={event => setParams(updateParams(params, { sort: event.currentTarget.value === "newest" ? null : event.currentTarget.value, offset: null }))}><option value="newest">Newest first</option><option value="oldest">Oldest first</option>{(section === "wishlist" || section === "ratings") && <option value="rating">Highest rated</option>}</select></label>{section === "collection" && <div className="view-toggle" role="group" aria-label="Collection layout"><button type="button" aria-pressed={shelf} onClick={() => setParams(updateParams(params, { layout: null }))}>Shelf</button><button type="button" aria-pressed={!shelf} onClick={() => setParams(updateParams(params, { layout: "list" }))}>List</button></div>}</div></div>
      {auth.busy || result.isPending ? <LibraryRowSkeleton /> : result.isError ? <RequestErrorState title="Library unavailable" message={result.error.message} onRetry={() => { if (isSessionError(result.error)) void auth.refresh(); else void result.refetch(); }} /> : <>
        {result.data.items.length ? shelf ? <CollectionShelf key={`${offset}:${sort}`} entries={result.data.items} returnTo={libraryReturnPath(`?${params}`)} actions={entry => <RecordActions userId={userId} entry={entry} section="collection" />} /> : <ol className="library-list">{result.data.items.map(entry => {
          const to = `/albums/${entry.album.id}`;
          const state = { returnTo: libraryReturnPath(`?${params.toString()}`) };
          return <li className="library-row live-library-row" key={entry.key}>
            <Link className="library-artwork" to={to} state={state}><AlbumArtwork album={entry.album} /></Link>
            <div className="library-album"><h2><Link to={to} state={state}>{entry.album.title}</Link></h2><p>{entry.album.artist}</p><p>{entry.detail}</p>{entry.acquiredOn && <p>Acquired {entry.acquiredOn}</p>}{entry.notes && <p className="copy-notes">{entry.notes}</p>}</div>
            <time className="library-date" dateTime={entry.date}><span>{section === "listening" ? "Listened" : section === "ratings" ? "Updated" : "Date added"}</span>{new Date(entry.date).toLocaleDateString("en-GB")}</time>
            {section === "wishlist" ? <div><WishlistButton mbid={String(entry.album.id)} initialSaved />{entry.recommendationId && <RecommendedListen userId={userId} recommendationId={entry.recommendationId}/>}</div> : <RecordActions userId={userId} entry={entry} section={section} />}
          </li>;
        })}</ol> : offset ? <p>No records on this page.</p> : activeView === "Ratings" ? <div className="content-state library-empty"><h2>No rated albums yet.</h2><p>Open a record and choose a rating from 1 to 10.</p><Link className="auth-secondary" to="/">Find a record →</Link></div> : <><EmptyLibraryState view={activeView} sourceFiltered={source !== "all"} onResetSource={() => setParams(updateParams(params, { source: null, friend: null, offset: null }))}/><div className="empty-next"><Link className="auth-secondary" to="/">Explore records →</Link></div></>}
        {(offset > 0 || result.data.nextOffset !== null) && <div className="edition-pagination"><button type="button" disabled={!offset} onClick={() => go(activeView, Math.max(0, offset - libraryPageSize))}>Previous</button><span>{result.data.items.length ? `${offset + 1}–${offset + result.data.items.length}` : "0"} of {result.data.total}</span><button type="button" disabled={result.data.nextOffset === null} onClick={() => { if (result.data.nextOffset !== null) go(activeView, result.data.nextOffset); }}>Next</button></div>}
      </>}
    </section>
  </main>;
}
