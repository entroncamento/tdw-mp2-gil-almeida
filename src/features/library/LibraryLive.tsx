import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../auth/AuthProvider";
import { AlbumArtwork } from "../catalogue/components/AlbumArtwork";
import { EmptyLibraryState, LibraryRowSkeleton, RequestErrorState } from "../../components/content-states";
import { libraryReturnPath } from "../../types/navigation";
import type { LibraryView } from "../../types/library";
import { libraryViewValues, readLibraryFilters, updateParams } from "../../utils/urlFilters";
import { listLibrary, libraryPageSize, isSessionError, type LibrarySection } from "./libraryApi";
import { WishlistButton } from "./WishlistButton";

const sections: Record<LibraryView, LibrarySection> = { "To Listen": "wishlist", Listened: "listening", Collection: "collection" };
const views: LibraryView[] = ["To Listen", "Listened", "Collection"];

export function LibraryLive() {
  const auth = useAuth();
  if (!auth.user) return null;
  return <LibraryForUser key={auth.user.id} userId={auth.user.id} />;
}
function LibraryForUser({ userId }: { userId: number }) {
  const auth = useAuth();
  const [params, setParams] = useSearchParams();
  const { activeView } = readLibraryFilters(params);
  const raw = params.get("offset") ?? "0";
  const offset = /^\d+$/.test(raw) && Number(raw) <= 10000 ? Number(raw) : 0;
  const section = sections[activeView];
  const result = useQuery({ queryKey: ["library", userId, section, offset], queryFn: ({ signal }) => listLibrary(userId, section, offset, signal), enabled: !auth.busy, retry: false, staleTime: 0, gcTime: 0 });
  const [notice, setNotice] = useState("");
  function go(view: LibraryView, next = 0) {
    setNotice("");
    setParams(updateParams(params, { view: view === "To Listen" ? null : libraryViewValues[view], offset: next ? String(next) : null, source: null, sort: null }));
  }
  return <main className="library-page">
    <section className="shell library-intro" aria-labelledby="library-title">
      <p className="eyebrow">PERSONAL ARCHIVE / LIBRARY</p><h1 id="library-title">Your library</h1>
      <p className="intro-copy">Your saved albums, listening history and record collection.</p>
      <div className="library-tabs" role="group" aria-label="Library views">{views.map(view => <button key={view} type="button" aria-pressed={activeView === view} onClick={() => go(view)}>{view}</button>)}</div>
    </section>
    <section className="shell library-results" aria-label="Library records">
      <div className="library-toolbar"><p>{result.isSuccess && !auth.busy ? <><strong>{result.data.total}</strong> records · newest first</> : "Personal archive"}</p></div>
      {notice && <p role="status">{notice}</p>}
      {auth.busy || result.isPending ? <LibraryRowSkeleton /> : result.isError ? <RequestErrorState title="Library unavailable" message={result.error.message} onRetry={() => { if (isSessionError(result.error)) void auth.refresh(); else void result.refetch(); }} /> : <>
        {result.data.items.length ? <ol className="library-list">{result.data.items.map(entry => {
          const to = `/albums/${entry.album.id}`;
          const state = { returnTo: libraryReturnPath(`?${params.toString()}`) };
          return <li className="library-row live-library-row" key={entry.key}>
            <Link className="library-artwork" to={to} state={state}><AlbumArtwork album={entry.album} /></Link>
            <div className="library-album"><h2><Link to={to} state={state}>{entry.album.title}</Link></h2><p>{entry.album.artist}</p><p>{entry.detail}</p></div>
            <time className="library-date" dateTime={entry.date}><span>{section === "listening" ? "Listened" : "Date added"}</span>{new Date(entry.date).toLocaleDateString("en-GB")}</time>
            {section === "wishlist" ? <WishlistButton mbid={String(entry.album.id)} initialSaved onChanged={saved => { if (!saved) setNotice("Removed from your listening queue."); }} /> : <Link className="library-open" to={to} state={state}>View</Link>}
          </li>;
        })}</ol> : offset ? <p>No records on this page.</p> : <EmptyLibraryState view={activeView} />}
        {(offset > 0 || result.data.nextOffset !== null) && <div className="edition-pagination"><button type="button" disabled={!offset} onClick={() => go(activeView, Math.max(0, offset - libraryPageSize))}>Previous</button><span>{result.data.items.length ? `${offset + 1}–${offset + result.data.items.length}` : "0"} of {result.data.total}</span><button type="button" disabled={result.data.nextOffset === null} onClick={() => { if (result.data.nextOffset !== null) go(activeView, result.data.nextOffset); }}>Next</button></div>}
      </>}
    </section>
  </main>;
}
