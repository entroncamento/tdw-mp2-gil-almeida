import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { getCoverArtUrl } from "../catalogue/services/coverArt";
import type { Album } from "../../types/album";
import { PhysicalRecordViewer } from "../albums/components/PhysicalRecordViewer";
import { ActionDialog } from "../../components/ui/ActionDialog";
import type { AlbumReturnPath } from "../../types/navigation";
import type { LibraryRecord } from "./libraryApi";
import { inspectableEdition, shelfColour, shelfIndex, shelfTarget, spineInk } from "./shelf";

function ShelfCover({ album }: { album: Album }) {
  const [failed, setFailed] = useState(false);
  const url = getCoverArtUrl(album.id, 500);
  return <span className="optical-cover">{url && !failed ? <img src={url} alt="" decoding="async" onError={() => setFailed(true)}/> : <span className="optical-cover-placeholder">{album.title}<small>{url ? "Artwork unavailable" : "Demo copy"}</small></span>}</span>;
}

export function CollectionShelf({ entries: records, returnTo, actions }: { entries: LibraryRecord[]; returnTo: AlbumReturnPath; actions?: (entry: LibraryRecord) => ReactNode }) {
  const [byColour, setByColour] = useState(false);
  const entries = byColour ? [...records].sort((a,b) => shelfColour(String(a.album.id)).localeCompare(shelfColour(String(b.album.id)))) : records;
  const [selected, setSelected] = useState<string | null>(null);
  const [inspected, setInspected] = useState<string | null>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const track = useRef<HTMLDivElement>(null);
  const index = shelfIndex(entries, selected);
  const entry = entries[index];
  const selectedKey = entry?.key;
  const inspection = entries.find(item => item.key === inspected);
  const edition = inspectableEdition(inspection?.edition);
  // Scroll within the shelf, not the page. Observe the expanding sleeve so it
  // remains reachable throughout the extraction animation, including on mobile.
  useEffect(() => {
    if (!selectedKey || !track.current) return;
    const container = track.current;
    const button = buttons.current.get(selectedKey);
    if (!button) return;
    const reveal = () => {
      const viewport = container.getBoundingClientRect();
      const item = button.getBoundingClientRect();
      if (item.width > viewport.width - 16 || item.left < viewport.left + 8) container.scrollLeft += item.left - viewport.left - 8;
      else if (item.right > viewport.right - 8) container.scrollLeft += item.right - viewport.right + 8;
    };
    reveal();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(reveal);
    observer?.observe(button);
    observer?.observe(container);
    return () => observer?.disconnect();
  }, [selectedKey, byColour]);
  if (!entry) return null;
  function choose(i: number, focus = false) {
    const target = entries[i];
    if (!target) return;
    setSelected(target.key);
    if (focus) buttons.current.get(target.key)?.focus({ preventScroll: true });
  }
  function keyboard(event: KeyboardEvent<HTMLButtonElement>, i: number) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next = shelfTarget(i, entries.length, event.key);
    if (next !== null) choose(next, true);
  }
  return <section className="shelf-layout optical-shelf" aria-label="Collection shelf, current page">
    <div className="shelf-stage">
      <div className="shelf-toolbar"><p className="eyebrow">PHYSICAL ARCHIVE / {entries.length} COPIES ON THIS PAGE</p><button className="text-action" aria-pressed={byColour} type="button" onClick={() => setByColour(current => !current)}>{byColour ? "Restore order" : "Group by colour"}</button></div>
      <div className="shelf-spines optical-track" ref={track} role="group" aria-label="Select a physical copy">
        {entries.map((item, i) => { const colour = shelfColour(String(item.album.id)); const active = i === index; const cd = item.formats?.length === 1 && item.formats[0].toLowerCase() === "cd"; return <button key={item.key} type="button" className={`record-spine optical-spine${active ? " is-extracted" : ""}`} style={{ backgroundColor: colour, color: spineInk(colour) }}
          ref={node => { if (node) buttons.current.set(item.key, node); else buttons.current.delete(item.key); }}
          aria-label={`${item.album.artist} — ${item.album.title}, copy ${i + 1} of ${entries.length}`} aria-pressed={active} title={`${item.album.artist} — ${item.album.title}`} onClick={() => choose(i)} onKeyDown={event => keyboard(event, i)}>
          <span className="optical-spine-face" aria-hidden="true"><span className="spine-format">{item.formats?.[0]?.includes("Vinyl") ? "LP" : cd ? "CD" : item.formats?.[0] === "Cassette" ? "MC" : String(i + 1).padStart(2, "0")}</span><span className="spine-label">{item.album.artist} — {item.album.title}</span><span className="spine-year">{item.album.year ?? "—"}</span></span>
          <span className={`optical-sleeve${cd ? " optical-sleeve-cd" : ""}`} aria-hidden="true">{active && <ShelfCover key={item.key} album={item.album}/>}</span>
        </button>; })}
      </div>
      <div className="shelf-board optical-board"><span>SPINE / PERSONAL MEDIA STORAGE</span><span>{String(index + 1).padStart(2,"0")} / {String(entries.length).padStart(2,"0")}</span></div>
      <div className="optical-shelf-nav"><button type="button" className="auth-secondary" disabled={index === 0} onClick={() => choose(index-1)}>← Previous</button><span aria-live="polite">Copy {index + 1} of {entries.length}</span><button type="button" className="auth-secondary" disabled={index === entries.length-1} onClick={() => choose(index+1)}>Next →</button></div>
      <p className="auth-note">Select a spine or use ← → while focused. Sleeve previews use album-level artwork; spine colours are illustrative. Inspect a CD edition to see its available original scans.</p>
    </div>
    <aside className="shelf-inspector" aria-label="Selected copy">
      <p className="eyebrow">SELECTED OBJECT / {String(index + 1).padStart(2,"0")}</p>
      <p className="shelf-artist">{entry.album.artist}</p><h2>{entry.album.title}</h2>
      <dl className="metadata-list"><div><dt>Edition</dt><dd>{entry.detail}</dd></div>{entry.catalogueNumbers?.length ? <div><dt>Catalogue no.</dt><dd>{entry.catalogueNumbers.join(", ")}</dd></div> : null}<div><dt>Acquired</dt><dd>{entry.acquiredOn ?? "Not recorded"}</dd></div><div><dt>Notes</dt><dd className="copy-notes">{entry.notes || "No notes"}</dd></div></dl>
      <div className="optical-copy-actions">{inspectableEdition(entry.edition) && <button className="auth-submit" type="button" onClick={() => setInspected(entry.key)}>Inspect this CD ↗</button>}
      <Link className="auth-secondary" to={`/albums/${entry.album.id}`} state={{ returnTo }}>Open album →</Link></div>
      {actions && <div key={entry.key}>{actions(entry)}</div>}
    </aside>
    {inspection && edition && <ActionDialog className="optical-inspect-dialog" title={`${inspection.album.title} — physical copy`} onClose={() => setInspected(null)}><PhysicalRecordViewer key={`${inspection.key}:${edition.id}`} album={inspection.album} edition={edition}/></ActionDialog>}
  </section>;
}
