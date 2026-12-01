import { useState, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import type { Album } from "../../../types/album";
import type { AlbumReturnPath } from "../../../types/navigation";
import { AlbumActivity } from "../../library/LibraryActions";
import { WishlistButton } from "../../library/WishlistButton";
import { AlbumArtwork } from "./AlbumArtwork";
import { getCrateIndex } from "../crateNavigation";

export function CrateDig({ albums, selected, onSelect, returnTo }: {
  albums: Album[];
  selected: string | null;
  onSelect: (id: string) => void;
  returnTo: AlbumReturnPath;
}) {
  const index = getCrateIndex(albums, selected);
  const album = albums[index];
  if (!album) return null;
  const move = (offset: number) => {
    const next = albums[index + offset];
    if (next) onSelect(String(next.id));
  };
  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.target instanceof HTMLElement && (event.target.closest("input, textarea, select, .album-activity, [contenteditable=true]") || event.target.isContentEditable)) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      move(event.key === "ArrowLeft" ? -1 : 1);
    }
  }
  return <section className="crate-dig" aria-label="Crate digging, current results page" onKeyDown={onKeyDown}>
    <div className="crate-topline"><p className="eyebrow">DIG / CURRENT PAGE</p><p aria-live="polite">Record {index + 1} of {albums.length}</p></div>
    <div className="crate-layout">
      <div className="crate-artwork-stack"><RecordSleeve key={album.id} album={album} /></div>
      <div className="crate-info">
        <p className="eyebrow">NOW BROWSING</p>
        <h2>{album.title}</h2><p>{album.artist}{album.year !== null ? ` · ${album.year}` : ""}</p>
        <div className="crate-actions">
          <Link className="auth-secondary" to={`/albums/${album.id}`} state={{ returnTo }}>Open record ↗</Link>
          <WishlistButton mbid={String(album.id)} />
        </div>
        <div className="crate-actions" aria-label="Browse records">
          <button type="button" className="auth-secondary" disabled={index === 0} onClick={() => move(-1)}>← Previous</button>
          <button type="button" className="auth-secondary" disabled={index === albums.length - 1} onClick={() => move(1)}>Next →</button>
        </div>
        <AlbumActivity key={album.id} mbid={String(album.id)} />
        <p className="crate-hint">← → Browse while focused here · F Flip while focused on sleeve. More records are available below.</p>
      </div>
    </div>
    <div className="crate-strip" aria-label="Records on this page">
      {albums.map((item, i) => <button key={item.id} type="button" aria-label={`${i + 1}. ${item.title} by ${item.artist}`} title={`${item.title} — ${item.artist}`} aria-pressed={i === index} onClick={() => onSelect(String(item.id))}><AlbumArtwork album={item} /></button>)}
    </div>
  </section>;
}

function RecordSleeve({ album }: { album: Album }) {
  const [back, setBack] = useState(false);
  return <div className="crate-sleeve" onKeyDown={event => { if (!event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === "f") { event.preventDefault(); setBack(current => !current); } }}>
    <button className="sleeve-face" type="button" aria-label={back ? "Turn sleeve to front" : "Turn sleeve over to read metadata"} aria-pressed={back} onClick={() => setBack(current => !current)}>{back ? <span className="crate-back"><span className="eyebrow">RECORD / CATALOGUE</span><strong className="sleeve-title">{album.title}</strong><span>Artist / {album.artist}</span><span>Year / {album.year ?? "Unknown"}</span><span>Open the record for editions and tracklists.</span></span> : <AlbumArtwork album={album} size={500} priority />}</button>
    <button type="button" className="auth-secondary crate-flip" aria-pressed={back} onClick={() => setBack(current => !current)}>{back ? "Show cover" : "Turn sleeve over"} ↻</button>
  </div>;
}
