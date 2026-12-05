import { useId, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/AuthProvider";
import { AlbumArtwork } from "../catalogue/components/AlbumArtwork";
import type { Album } from "../../types/album";
import { getDiary, getCollection, getDNA, getEditions, saveNote, saveCopy, toggleEdition, type Page, type Listen, type Copy, type Count, type Edition } from "./archiveApi";
import { archiveTab, archiveTabs, monthGrid, moveMonth, percentage, type ArchiveTab } from "./archivePresentation";
import "./archive.css";
import { RatedAlbumCharts } from "./RatedAlbumCharts";
import { Yearbook, ImportedDNA } from "./ArchiveStudio";
import { ScrobbleImport } from "./ScrobbleImport";

const labels = { diary: "Listening diary", collection: "Collection intelligence", dna: "Music DNA", yearbook: "Personal yearbook" };
const colours = ["black", "grey", "white", "brown", "red", "orange", "yellow", "green", "blue", "purple", "pink"];
const conditions = ["M", "NM", "VG+", "VG", "G+", "G", "F", "P"];
const key = (user: number, ...parts: unknown[]) => ["library", user, "archive", ...parts];
const monthNow = () => new Date().toISOString().slice(0, 7);
const dateText = (date: string) => new Date(date).toLocaleString("en-GB", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" });
function State({ loading, error, retry }: { loading: boolean; error: Error | null; retry: () => void }) {
  return loading ? <p role="status" className="archive-status">Loading archive…</p> : error ? <div role="alert" className="archive-error"><p>{error.message}</p><button type="button" onClick={retry}>Retry</button></div> : null;
}
function Pager<T>({ page, offset, change }: { page: Page<T>; offset: number; change: (next: number) => void }) {
  if (!offset && page.next_offset === null) return null;
  return <div className="archive-pager"><button disabled={!offset} onClick={() => change(Math.max(0, offset - 24))}>Previous</button><span>{page.items.length ? offset + 1 : 0}–{offset + page.items.length} / {page.total}</span><button disabled={page.next_offset === null} onClick={() => page.next_offset !== null && change(page.next_offset)}>Next</button></div>;
}
function Search({ value, onSearch, label }: { value: string; onSearch: (q: string) => void; label: string }) {
  const [draft, setDraft] = useState(value);
  return <form className="archive-search" onSubmit={event => { event.preventDefault(); onSearch(draft.trim()); }}><label>{label}<input value={draft} onChange={event => setDraft(event.target.value)} maxLength={120}/></label><button type="submit">Search</button></form>;
}
function Metrics({ values }: { values: [string, string | number][] }) {
  return <div className="archive-metrics">{values.map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>;
}
function Record({ album, children }: { album: Album; children?: ReactNode }) {
  const { pathname, search } = useLocation();
  const state = { returnTo: pathname + search, previewAlbum: album };
  return <article className="archive-record"><Link to={`/albums/${album.id}`} state={state} className="archive-art" data-record-cover={String(album.id)} data-record-side="grid"><AlbumArtwork album={album}/></Link><div><h3><Link to={`/albums/${album.id}`} state={state}>{album.title}</Link></h3><p>{album.artist}{album.year ? ` · ${album.year}` : ""}</p>{children}</div></article>;
}
function useArchiveWrite(user: number) {
  const client = useQueryClient();
  return useMutation({ mutationFn: (operation: () => Promise<unknown>) => operation(), onSuccess: async () => { await client.invalidateQueries({ queryKey: key(user) }); } });
}
function WriteState({ mutation }: { mutation: ReturnType<typeof useArchiveWrite> }) {
  return mutation.isError ? <p role="alert" className="archive-error">{mutation.error.message}</p> : mutation.isSuccess ? <p role="status" className="archive-muted">Saved.</p> : null;
}
function Note({ user, row }: { user: number; row: Listen }) {
  const [notes, setNotes] = useState(row.notes ?? ""); const mutation = useArchiveWrite(user);
  return <form className="archive-edit" onSubmit={event => { event.preventDefault(); mutation.mutate(() => saveNote(user, row.id, notes)); }}><label>Private listening notes<textarea maxLength={2000} rows={3} value={notes} onChange={event => setNotes(event.target.value)}/></label><button disabled={mutation.isPending || notes === (row.notes ?? "")} type="submit">Save note</button><WriteState mutation={mutation}/></form>;
}
function DiaryView({ user }: { user: number }) {
  const [month, setMonth] = useState(monthNow); const [day, setDay] = useState(""); const [offset, setOffset] = useState(0);
  const result = useQuery({ queryKey: key(user, "diary", month, day, offset), queryFn: ({ signal }) => getDiary(user, month, day, offset, signal), retry: false, gcTime: 0 });
  function selectMonth(step: number) { setMonth(moveMonth(month, step)); setDay(""); setOffset(0); }
  return <><h2>Every record, every day.</h2><p className="archive-muted">Calendar and times use UTC. Repeat listens count separately; notes are never shared.</p><div className="archive-pager"><button onClick={() => selectMonth(-1)}>Previous month</button><strong>{month}</strong><button disabled={month >= monthNow()} onClick={() => selectMonth(1)}>Next month</button></div><State loading={result.isPending} error={result.error} retry={() => void result.refetch()}/>{result.data && <><Metrics values={[["Listens this month", result.data.listens], ["Unique albums", result.data.unique_albums]]}/><div className="archive-calendar">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(name => <span key={name}>{name}</span>)}{monthGrid(month).map((date, index) => date ? <button type="button" key={date} aria-pressed={day === date} aria-label={`${date}, ${result.data?.days.find(row => row.day === date)?.count ?? 0} listens`} onClick={() => { setDay(day === date ? "" : date); setOffset(0); }}><strong>{Number(date.slice(-2))}</strong><small>{result.data?.days.find(row => row.day === date)?.count || "·"}</small></button> : <span key={`blank-${index}`}/>)}</div><h3>{day || "All listens this month"}</h3>{day && <button onClick={() => { setDay(""); setOffset(0); }}>Show whole month</button>}<div className="archive-feed">{result.data.records.items.map(row => <Record key={row.id} album={row.album}><p>{dateText(row.date)} UTC</p><Note key={`${row.id}:${row.notes ?? ""}`} user={user} row={row}/></Record>)}</div>{!result.data.records.items.length && <p>No listening events for this period. <Link to="/library?view=listened">Open library</Link>.</p>}<Pager page={result.data.records} offset={offset} change={setOffset}/></>}</>;
}
function Bars({ title, rows, previewLimit, selected, onSelect }: {
  title: string;
  rows: Count[];
  previewLimit?: number;
  selected?: string;
  onSelect?: (label: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const rowsId = useId();
  const canExpand = previewLimit !== undefined && rows.length > previewLimit;
  const max = rows.reduce((highest, row) => Math.max(highest, Number(row.count)), 1);

  return (
    <section className="archive-bars">
      <div className="archive-bars-heading">
        <h3>{title}</h3>
        {canExpand && (
          <button type="button" aria-expanded={expanded} aria-controls={rowsId} onClick={() => setExpanded(value => !value)}>
            {expanded ? "Show fewer genres" : `Show all genres (${rows.length})`}
          </button>
        )}
      </div>
      <div id={rowsId} className="archive-bar-rows">
        {rows.length ? rows.slice(0, expanded ? undefined : previewLimit).map(row => {
          const content = <>
            <span>{row.label}</span>
            <meter aria-hidden={onSelect ? true : undefined} aria-label={`${row.label}: ${row.count}`} min={0} max={max} value={Number(row.count)}/>
            <strong>{row.count}</strong>
          </>;
          return onSelect ? (
            <button type="button" className="archive-bar-row" key={row.label} aria-pressed={selected === String(row.label)} onClick={() => onSelect(String(row.label))}>
              {content}
            </button>
          ) : <div className="archive-bar-row" key={row.label}>{content}</div>;
        }) : <p>No data yet.</p>}
      </div>
    </section>
  );
}
function EditionText({ edition }: { edition: Edition }) { return <p>{edition.title} · {[edition.formats.join(" / "), edition.country, edition.date].filter(Boolean).join(" · ") || "Unknown edition metadata"}</p>; }
function CopyEdit({ user, row }: { user: number; row: Copy }) {
  const [condition, setCondition] = useState(row.condition ?? ""); const [colour, setColour] = useState(row.colour ?? ""); const mutation = useArchiveWrite(user);
  return <form className="archive-edit archive-controls" onSubmit={event => { event.preventDefault(); mutation.mutate(() => saveCopy(user, row.id, condition, colour)); }}><label>Condition<select value={condition} onChange={event => setCondition(event.target.value)}><option value="">Unspecified</option>{conditions.map(value => <option key={value}>{value}</option>)}</select></label><label>Spine colour<select value={colour} onChange={event => setColour(event.target.value)}><option value="">Unspecified</option>{colours.map(value => <option key={value}>{value}</option>)}</select></label>{colour && <span className="archive-swatch" aria-label={`Colour: ${colour}`} style={{ backgroundColor: colour }}/>}<button disabled={mutation.isPending || (condition === (row.condition ?? "") && colour === (row.colour ?? ""))}>Save copy</button><WriteState mutation={mutation}/></form>;
}
function EditionWishlist({ user, initialEdition }: { user: number; initialEdition: string }) {
  const [edition, setEdition] = useState(initialEdition); const [q, setQ] = useState(""); const [saved, setSaved] = useState(!initialEdition); const [offset, setOffset] = useState(0); const mutation = useArchiveWrite(user);
  const result = useQuery({ queryKey: key(user, "editions", q, saved, offset, edition), queryFn: ({ signal }) => getEditions(user, q, saved, offset, signal, edition), retry: false, gcTime: 0 });
  return <section id="edition-wishlist"><h3>Specific editions wishlist</h3><p className="archive-muted">Separate from your album wishlist. Search local editions or open a selected edition from an album. An explicit save can import an edition if needed.</p><div className="archive-controls"><button aria-pressed={saved} onClick={() => { setSaved(true); setEdition(""); setOffset(0); }}>Saved editions</button><button aria-pressed={!saved} onClick={() => { setSaved(false); setEdition(""); setOffset(0); }}>Search editions</button></div>{!saved && <Search label="Edition title or artist" value={q} onSearch={value => { setQ(value); setEdition(""); setOffset(0); }}/>}<WriteState mutation={mutation}/><State loading={result.isPending} error={result.error} retry={() => void result.refetch()}/>{result.data && <><div className="archive-feed">{result.data.items.map(row => <Record key={row.edition.mbid} album={row.album}><EditionText edition={row.edition}/><button disabled={mutation.isPending} onClick={() => mutation.mutate(() => toggleEdition(user, row.edition.mbid, !row.saved))}>{row.saved ? "Remove edition" : "Save edition"}</button></Record>)}</div>{!result.data.items.length && <p>No editions in this view.</p>}{edition && !result.data.items.length && <button disabled={mutation.isPending} onClick={() => mutation.mutate(() => toggleEdition(user, edition, true))}>Import and save selected edition</button>}<Pager page={result.data} offset={offset} change={setOffset}/></>}</section>;
}
const collectionFilters = [
  { key: "decade", label: "Decade", title: "By decade", data: "decades" },
  { key: "condition", label: "Condition", title: "By condition", data: "conditions" },
  { key: "genre", label: "Genre", title: "By genre", data: "genres", previewLimit: 8 },
] as const;
const emptyCollectionFilters = { decade: "", condition: "", genre: "" };
const collectionFilterLabel = (key: keyof typeof emptyCollectionFilters, value: string) =>
  key === "decade" && value !== "Unknown" ? `${value}s` : value;

function CollectionView({ user, edition }: { user: number; edition: string }) {
  const [order, setOrder] = useState("newest");
  const [filters, setFilters] = useState(emptyCollectionFilters);
  const [offset, setOffset] = useState(0);
  const resultsHeading = useRef<HTMLHeadingElement>(null);
  const result = useQuery({
    queryKey: key(user, "collection", order, filters, offset),
    queryFn: ({ signal }) => getCollection(user, order, filters, offset, signal),
    placeholderData: keepPreviousData,
    retry: false,
    gcTime: 0,
  });
  const data = result.data;
  const activeFilters = collectionFilters
    .filter(({ key }) => filters[key])
    .map(({ key }) => collectionFilterLabel(key, filters[key]));

  function applyFilters(next: typeof emptyCollectionFilters) {
    setFilters(next);
    setOffset(0);
  }

  return <>
    <h2>Objects you keep.</h2>
    <Link to="/library?view=collection">Open physical shelf →</Link>
    {edition && <EditionWishlist key={edition} user={user} initialEdition={edition}/>}
    <State loading={result.isPending} error={result.error} retry={() => void result.refetch()}/>
    {data && <>
      <Metrics values={[["Physical copies", data.copies], ["Unique editions", data.unique_editions]]}/>
      <div className="archive-insights">
        {collectionFilters.map(filter => (
          <Bars key={filter.key} title={filter.title} rows={data[filter.data]}
            previewLimit={"previewLimit" in filter ? filter.previewLimit : undefined}
            selected={filters[filter.key]}
            onSelect={value => {
              applyFilters({ ...emptyCollectionFilters, [filter.key]: value });
              resultsHeading.current?.focus();
            }}/>
        ))}
      </div>
      <p className="archive-muted">Genre counts can overlap. Decades refer to first album release. Grades apply to individual copies.</p>
      <h3 ref={resultsHeading} tabIndex={-1} className="archive-collection-results">
        {activeFilters.length ? activeFilters.join(" · ") : "Physical copies"}
      </h3>
      <div className="archive-controls">
        <label>Order<select value={order} onChange={event => { setOrder(event.target.value); setOffset(0); }}>
          <option value="newest">Newest</option>
          <option value="colour">Spine colour</option>
          <option value="decade">Decade</option>
          <option value="genre">Genre</option>
        </select></label>
        {collectionFilters.map(filter => (
          <label key={filter.key}>{filter.label}<select value={filters[filter.key]} onChange={event => applyFilters({ ...filters, [filter.key]: event.target.value })}>
            <option value="">All</option>
            {data[filter.data].map(row => <option key={row.label} value={row.label}>{collectionFilterLabel(filter.key, String(row.label))}</option>)}
          </select></label>
        ))}
        {activeFilters.length > 0 && <button type="button" onClick={() => applyFilters(emptyCollectionFilters)}>Clear filters</button>}
      </div>
      {result.isPlaceholderData ? <p role="status">Loading matching copies…</p> : <>
        <p role="status">{data.records.total} {data.records.total === 1 ? "copy" : "copies"}</p>
        <div className="archive-feed">
          {data.records.items.map(row => (
            <Record key={row.id} album={row.album}>
              <EditionText edition={row.edition}/>
              <CopyEdit key={`${row.id}:${row.condition}:${row.colour}`} user={user} row={row}/>
            </Record>
          ))}
        </div>
        {!data.records.items.length && <p>No physical copies in this view.</p>}
        <Pager page={data.records} offset={offset} change={setOffset}/>
      </>}
    </>}
    {!edition && <EditionWishlist user={user} initialEdition=""/>}
  </>;
}
function DNAView({ user }: { user: number }) {
  const result = useQuery({ queryKey: key(user, "dna"), queryFn: ({ signal }) => getDNA(user, signal), retry: false, gcTime: 0 });
  return <><h2>What you sound like.</h2><p className="archive-muted">Your profile is derived from actual listening events and ratings, not a guessed personality score.</p><State loading={result.isPending} error={result.error} retry={() => void result.refetch()}/>{result.data && <><Metrics values={[["Lifetime listens", result.data.listens], ["Unique albums", result.data.albums], ["Rated albums", result.data.rated], ["Average rating", result.data.average_rating == null ? "—" : Number(result.data.average_rating).toFixed(1)]]}/><div className="archive-insights"><Bars title="Top artists / listens" rows={result.data.artists}/><Bars title="Listening activity / 12 months" rows={result.data.trend}/><Bars title="Ratings distribution" rows={result.data.scores}/></div><RatedAlbumCharts user={user} genres={result.data.genres} decades={result.data.decades ?? []}/><h3>Changing tastes</h3><div className="archive-evolution">{result.data.trend.map(row => <div key={row.label}><strong>{row.label}</strong><span>{row.top_artist ?? "—"}</span><span>{row.top_genre ?? "—"}</span></div>)}</div><p className="archive-muted">Monthly most-listened artist and genre (where known).</p><p className="archive-muted">Genre metadata covers {percentage(result.data.genre_covered_listens, result.data.listens)}% of listens. Artists and genres can overlap.</p></>}</>;
}
function ArchiveNavigation({ view, onChange }: { view: ArchiveTab; onChange: (tab: ArchiveTab) => void }) {
  return (
    <>
      <nav className="archive-tabs archive-desktop-navigation" aria-label="Archive views">
        {archiveTabs.map(tab => (
          <button key={tab} type="button" aria-pressed={tab === view} onClick={() => onChange(tab)}>
            {labels[tab]}
          </button>
        ))}
      </nav>
      <label className="archive-mobile-navigation">
        Archive view
        <select value={view} onChange={event => onChange(archiveTab(event.target.value))}>
          {archiveTabs.map(tab => <option key={tab} value={tab}>{labels[tab]}</option>)}
        </select>
      </label>
    </>
  );
}

function ArchiveForUser({ user }: { user: number }) {
  const [params, setParams] = useSearchParams();
  const view = archiveTab(params.get("view"));
  const importing = params.get("view") === "import";

  return (
    <main className="shell archive-page">
      <header className="archive-front"><p className="eyebrow">YOUR LISTENING, OVER TIME</p>
      <h1>Archive</h1></header>
      <ArchiveNavigation view={importing ? "dna" : view} onChange={tab => setParams({ view: tab })}/>
      {importing ? <ScrobbleImport/> : view === "diary" ? <DiaryView user={user}/>
        : view === "collection" ? <CollectionView user={user} edition={params.get("edition") ?? ""}/>
        : view === "dna" ? <><Link className="auth-secondary" to="/archive?view=import">Import Last.fm</Link><DNAView user={user}/><ImportedDNA user={user}/></>
        : <Yearbook user={user}/>}
    </main>
  );
}
export function ArchivePage() {
  const auth = useAuth();
  if (auth.busy) return <main className="shell archive-page"><p role="status">Checking session…</p></main>;
  return auth.user ? <ArchiveForUser key={auth.user.id} user={auth.user.id}/> : null;
}
