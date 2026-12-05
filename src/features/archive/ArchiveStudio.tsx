import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { studioKey, studioRead, type Count, type ScrobbleStats, type Yearbook as YearbookData } from "./studioApi";
import { RatedAlbumCharts } from "./RatedAlbumCharts";
import "./studio.css";

function State({ loading, error, retry }: { loading: boolean; error: Error | null; retry: () => void }) {
  return loading ? <p role="status">Loading…</p> : error ? <div role="alert" className="archive-error">{error.message} <button type="button" onClick={retry}>Retry</button></div> : null;
}
function Metrics({ values }: { values: [string, string | number][] }) { return <div className="archive-metrics">{values.map(([label, count]) => <div key={label}><span>{label}</span><strong>{count}</strong></div>)}</div>; }
function Bars({ title, rows, links }: { title: string; rows: Count[]; links?: "albums" }) {
  const max = Math.max(1, ...rows.map(row => Number(row.count)));
  return <section className="archive-bars"><h3>{title}</h3>{!rows.length && <p className="archive-muted">No data yet.</p>}{rows.map((row, i) => <div key={`${row.mbid ?? row.label}-${i}`}><span>{links && row.mbid ? <Link to={`/${links}/${row.mbid}`}>{row.label}</Link> : row.label}</span><meter min={0} max={max} value={Number(row.count)} aria-label={`${row.label}: ${row.count}`}/><strong>{row.count}</strong></div>)}</section>;
}
export function ImportedDNA({ user }: { user: number }) {
  const result = useQuery({ queryKey: studioKey(user, "scrobbles"), queryFn: ({ signal }) => studioRead<ScrobbleStats>(user, "/scrobbles", {}, signal), retry: false, gcTime: 0 });
  return <section><h2>Listening history / Last.fm</h2><p className="archive-muted">Imported track plays, kept separate from full-album listening events.</p><State loading={result.isPending} error={result.error} retry={() => void result.refetch()}/>{result.data && <><Metrics values={[["Imported scrobbles", result.data.count]]}/><div className="archive-insights"><Bars title="Track plays by artist" rows={result.data.artists}/><Bars title="Most played tracks" rows={result.data.tracks}/><Bars title="Album-tagged track plays" rows={result.data.albums}/>{result.data.trend && <Bars title="Track plays / last 12 months" rows={result.data.trend}/>}</div></>}</section>;
}
function YearbookView({ user }: { user: number }) {
  const now = new Date().getUTCFullYear(); const [year, setYear] = useState(now); const [draft, setDraft] = useState(String(now)); const result = useQuery({ queryKey: studioKey(user, "yearbook", year), queryFn: ({ signal }) => studioRead<YearbookData>(user, "/yearbook", { year }, signal), retry: false, gcTime: 0 });
  return <><h2>One year, in records.</h2><form className="archive-search" onSubmit={e => { e.preventDefault(); setYear(Number(draft)); }}><label>Year (UTC)<input type="number" min="1900" max={now} required value={draft} onChange={e => setDraft(e.target.value)}/></label><button type="submit">Open yearbook</button></form><State loading={result.isPending} error={result.error} retry={() => void result.refetch()}/>{result.data && <><div className="studio-year-title"><span>PERSONAL YEARBOOK / {year === now ? "YEAR TO DATE" : "COMPLETE YEAR"}</span><strong>{result.data.year}</strong></div><Metrics values={[["Album listens", result.data.listens], ["Unique albums", result.data.unique_albums], ["Last.fm track plays", result.data.imported.count]]}/><div className="archive-insights"><Bars title="Album listening by month" rows={result.data.months.map(m => ({ label: new Date(Date.UTC(year, m.month - 1, 1)).toLocaleString("en", { month: "short", timeZone: "UTC" }), count: m.listens }))}/><Bars title="Track plays by month" rows={result.data.months.map(m => ({ label: new Date(Date.UTC(year, m.month - 1, 1)).toLocaleString("en", { month: "short", timeZone: "UTC" }), count: m.scrobbles }))}/><Bars title="Most logged albums" rows={result.data.albums} links="albums"/><Bars title="Artists / album listens" rows={result.data.artists}/><Bars title="Artists / track plays" rows={result.data.imported.artists}/><Bars title="Tracks / track plays" rows={result.data.imported.tracks}/><Bars title="Albums / tagged track plays" rows={result.data.imported.albums}/></div><RatedAlbumCharts key={year} user={user} year={year} genres={result.data.genres} decades={result.data.decades ?? []}/><p className="archive-muted">Counts represent recorded activity, not total time spent listening. Genre data may be incomplete and categories can overlap.</p></>}</>;
}
export function Yearbook({ user }: { user: number }) {
  return <section className="studio-page"><YearbookView user={user}/></section>;
}
