import { Component, lazy, Suspense, useCallback, useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Album, ReleaseSummary } from '../../../types/album';
import { getCoverArtUrl } from '../../catalogue/services/coverArt';
import { physicalModel } from '../physicalEdition';
import { AlbumArtwork } from '../../catalogue/components/AlbumArtwork';
import { editionArtworkQuery, editionTextureScans, type EditionScan } from '../../catalogue/services/editionArtwork';
import { FRONT_ANGLE, physicalGesture, type ObjectPart } from '../physicalGesture';
import type { RecordPointerTilt, ScanStatus } from './PhysicalRecordScene';
const Scene = lazy(() => import('./PhysicalRecordScene'));
const AlternateScene = lazy(() => import('./AlternateRecordScene'));
export class SceneBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}
function ScanImage({ scan }: { scan: EditionScan }) {
  const [failed, setFailed] = useState(false);
  return <figure className="physical-scan">{failed ? <p role="status">Scan could not be loaded.</p> : <img src={scan.preview} alt={scan.types.join(' / ') || 'Edition scan'} onError={() => setFailed(true)} decoding="async"/>}<figcaption>{scan.types.join(' / ') || 'Other'}{scan.comment && ` — ${scan.comment}`} · <a href={scan.url} target="_blank" rel="noreferrer">Original scan ↗</a></figcaption></figure>;
}
type ViewerMode = 'cover' | 'object' | 'scans';

export function PhysicalRecordViewer({ album, edition, albumDetail = false }: { album: Album; edition: ReleaseSummary; albumDetail?: boolean }) {
  // On small touch screens, show artwork first; load the lazy 3D scene on request.
  const [mode,setMode] = useState<ViewerMode>(() =>
    typeof window !== 'undefined' && window.matchMedia('(max-width: 760px) and (pointer: coarse)').matches ? 'cover' : 'object');
  return <EditionViewer key={edition.id} album={album} edition={edition} mode={mode} setMode={setMode} albumDetail={albumDetail}/>;
}

function EditionViewer({ album, edition, mode, setMode, albumDetail }: {
  album: Album; edition: ReleaseSummary; mode: ViewerMode; setMode: (mode: ViewerMode) => void; albumDetail: boolean;
}) {
  const model = physicalModel(edition) ?? 'cd';
  const cd = model === 'cd';
  const vinyl = model === 'vinyl';
  const result = useQuery(editionArtworkQuery(edition.id));
  const art = result.data;
  const [freeRotation,setFreeRotation] = useState(false);
  const [opened,setOpened] = useState(false), [extracted,setExtracted] = useState(false);
  const [rotation,setRotation] = useState<[number,number]>(FRONT_ANGLE);
  const [bookletOut,setBookletOut] = useState(false);
  const [bookletOnly,setBookletOnly] = useState(false);
  const [index,setIndex] = useState(0);
  const [statuses,setStatuses] = useState<Record<string,ScanStatus>>({});
  const [reduced,setReduced] = useState(() => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const pointerTilt = useRef<RecordPointerTilt>({ x: 0, y: 0 }).current;
  const setTilt = useCallback((x: number, y: number) => {
    if (pointerTilt.x === x && pointerTilt.y === y) return;
    pointerTilt.x = x;
    pointerTilt.y = y;
    pointerTilt.invalidate?.();
  }, [pointerTilt]);
  const resetTilt = useCallback(() => setTilt(0, 0), [setTilt]);
  useEffect(() => { const media = window.matchMedia('(prefers-reduced-motion: reduce)'); const update = () => { if (media.matches) resetTilt(); setReduced(media.matches); }; media.addEventListener('change',update); return () => media.removeEventListener('change',update); }, [resetTilt]);
  const onTexture = useCallback((slot: string,status: ScanStatus) => setStatuses(old => old[slot] === status ? old : {...old,[slot]:status}), []);
  const hit = useRef<{ part: ObjectPart; id: number } | null>(null);
  const markHit = useCallback((part: ObjectPart, id: number) => { hit.current = {part,id}; }, []);
  const drag = useRef<{ id: number; x: number; y: number; rotation: [number,number]; part: ObjectPart | null; moved: boolean } | null>(null);
  function selectMode(next: 'cover'|'object'|'scans') { resetTilt(); setFreeRotation(false); setMode(next); }
  function toggleCase() { setExtracted(false); setBookletOut(false); setOpened(v=>!v); setRotation(FRONT_ANGLE); }
  function toggleDisc() { setBookletOut(false); setExtracted(v=>!v); }
  function toggleBooklet() { setExtracted(false); setBookletOut(v=>!v); }
  function down(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || drag.current || (event.target instanceof Element && event.target.closest('button,a'))) return;
    const part = hit.current?.id === event.pointerId ? hit.current.part : null;
    hit.current = null;
    drag.current = {id:event.pointerId,x:event.clientX,y:event.clientY,rotation,part,moved:false};
    resetTilt();
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function followPointer(event: PointerEvent<HTMLDivElement>) {
    if (!albumDetail || reduced || event.pointerType !== 'mouse') return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = 2 * (event.clientX - bounds.left) / bounds.width - 1;
    const y = 2 * (event.clientY - bounds.top) / bounds.height - 1;
    if (Math.abs(x) > 1 || Math.abs(y) > 1) { resetTilt(); return; }
    const radius = Math.max(1, Math.hypot(x, y));
    setTilt(x / radius, y / radius);
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start) { followPointer(event); return; }
    if (start.id !== event.pointerId) return;
    const dx = event.clientX-start.x, dy = event.clientY-start.y;
    if (Math.hypot(dx,dy) >= 7) start.moved = true;
    if (start.moved && !(opened && (start.part === 'disc' || start.part === 'booklet'))) setRotation([Math.max(-.65,Math.min(.65,start.rotation[0]+dy/180)),start.rotation[1]+dx/180]);
  }
  function end(event: PointerEvent<HTMLDivElement>) {
    const start=drag.current; if (!start || start.id!==event.pointerId) return;
    drag.current=null;
    if (event.type !== 'pointerup') return;
    followPointer(event);
    const dx=event.clientX-start.x, dy=event.clientY-start.y;
    if (start.moved && Math.hypot(dx,dy)<7) return;
    const action=physicalGesture(start.part,dx,dy,opened);
    if (!cd) {
      if (!start.moved && Math.hypot(dx, dy) < 7 && start.part === 'disc') toggleDisc();
      return;
    }
    if (action==='case') toggleCase();
    else if (opened && action==='disc') toggleDisc();
    else if (opened && action==='booklet') toggleBooklet();
  }
  const scans = bookletOnly ? art?.booklet : art?.scans;
  const scan = scans?.[Math.min(index,Math.max(0,scans.length-1))];
  const textures = editionTextureScans(art);
  const unavailable = Object.entries(statuses).filter(([,status]) => status==='failed').map(([slot]) => slot);
  const source = `https://musicbrainz.org/release/${edition.id}/cover-art`;
  const fallback = <div className="physical-fallback"><AlbumArtwork album={album} size={500} priority/><button type="button" className="auth-secondary" onClick={() => selectMode('scans')}>View original scans instead</button></div>;
  return <section className="physical-viewer" aria-label="Physical edition viewer">
    <header className="physical-heading"><span>PHYSICAL EDITION</span><span>{[edition.country,edition.date,edition.formats.join(' / ')].filter(Boolean).join(' · ')}</span></header>
    <div className="physical-toolbar physical-mode" role="group" aria-label="Viewer mode"><button type="button" aria-pressed={mode==='cover'} onClick={() => selectMode('cover')}>Cover</button><button type="button" aria-pressed={mode==='object'} onClick={() => selectMode('object')}>3D object</button><button type="button" aria-pressed={mode==='scans'} onClick={() => {setBookletOnly(false);setIndex(0);selectMode('scans');}}>Original scans {art ? `(${art.scans.length})` : ''}</button></div>
    {mode==='cover' ? <div className="physical-cover-preview"><AlbumArtwork album={album} size={500} priority/><p className="physical-hint">Representative album artwork. Inspect the 3D object or original scans for the selected edition.</p><button className="auth-secondary" type="button" onClick={() => selectMode('object')}>Inspect in 3D</button></div> : result.isPending ? <div className="physical-fallback"><AlbumArtwork album={album} size={500} priority/><p role="status">Looking up edition scans…</p></div> : <>
      {result.isError && <p className="physical-notice" role="status">{result.error.message} <button type="button" onClick={() => void result.refetch()}>Retry artwork</button></p>}
      {mode==='object' ? <>
        <div className="physical-touch-tools"><button type="button" className="auth-secondary" aria-pressed={freeRotation} onClick={() => setFreeRotation(value => !value)}>Free rotation {freeRotation ? 'on' : 'off'}</button><span>{freeRotation ? 'Drag in any direction. Turn off to scroll over the object.' : 'Swipe sideways to inspect; swipe up or down to scroll.'}</span></div>
        <div className={`physical-stage${freeRotation ? ' physical-stage-free' : ''}`} onPointerDown={down} onPointerMove={move} onPointerLeave={resetTilt} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
          <SceneBoundary fallback={fallback}><Suspense fallback={<div className="physical-object-preview"><AlbumArtwork album={album} priority/><span role="status">Preparing physical edition…</span></div>}>{model === 'cd' ? <Scene onHit={markHit} bookletOut={bookletOut} opened={opened} extracted={extracted} rotation={rotation} reduced={reduced} title={album.title} front={textures.front?.preview} back={textures.back?.preview} disc={textures.disc?.preview} inside={textures.inside?.preview} tray={textures.tray?.preview} onTexture={onTexture} pointerTilt={albumDetail ? pointerTilt : undefined} fallback={fallback}/> :
            <AlternateScene format={model} extracted={extracted} onMediaHit={id => markHit("disc", id)} rotation={rotation} reduced={reduced} title={album.title}
              front={textures.front?.preview ?? getCoverArtUrl(album.id, 500) ?? undefined} back={textures.back?.preview}
              onTexture={onTexture} pointerTilt={albumDetail ? pointerTilt : undefined} fallback={fallback} />}</Suspense></SceneBoundary>
        </div>
        <div className="physical-toolbar physical-object-controls" role="group" aria-label="Physical object controls">{cd && <><button type="button" aria-pressed={opened} onClick={toggleCase}>{opened?'Close case':'Open case'}</button><button type="button" disabled={!opened} aria-pressed={extracted} onClick={toggleDisc}>{extracted?'Return disc':'Extract disc'}</button></>}{!cd && <button type="button" aria-pressed={extracted} onClick={toggleDisc}>{vinyl ? (extracted?'Return record':'Slide record out') : (extracted?'Return cassette':'Lift cassette')}</button>}<button type="button" onClick={() => setRotation(([x,y])=>[x,y+Math.PI])}>Turn over</button><button type="button" onClick={() => setRotation(FRONT_ANGLE)}>Front view</button>{cd && <button type="button" disabled={!opened} aria-pressed={bookletOut} onClick={toggleBooklet}>{bookletOut?'Return booklet':'Lift booklet'}</button>}{Boolean(art?.booklet.length) && <button type="button" onClick={() => {setBookletOnly(true);setIndex(0);selectMode('scans');}}>Read booklet ↗</button>}</div>
        <p className="physical-hint">{vinyl ? 'Click the vinyl to slide the record in or out · Drag to rotate' : !cd ? 'Click to lift or return the cassette · Drag to rotate' : opened ? 'Drag the disc or booklet to lift it · Drag the case to rotate' : 'Click the case to open · Drag to inspect'}</p>
        <p className="physical-notice" role="status">{unavailable.length ? `Could not load textures: ${unavailable.join(', ')}. Original scans may still be available in the scans view.` : art?.scans.length ? `${art.scans.length} approved scans found. Unscanned surfaces are represented generically.` : result.isError ? 'Edition scan coverage is unknown. Generic model shown.' : 'No edition scans available. Generic model shown.'}</p>
      </> : scan ? <>
        <p className="physical-hint">{bookletOnly ? "Booklet scans · archive order" : "Original edition scans"}</p><ScanImage key={scan.id} scan={scan}/><div className="physical-toolbar" role="group" aria-label="Browse scans"><button type="button" disabled={index===0} onClick={() => setIndex(v=>Math.max(0,v-1))}>← Previous</button><span aria-live="polite">{index+1} / {scans?.length}</span><button type="button" disabled={index+1 >= (scans?.length ?? 0)} onClick={() => setIndex(v=>v+1)}>Next →</button></div>
        <label className="physical-select">Select scan<select value={scan.id} onChange={event => setIndex(Math.max(0,scans?.findIndex(item=>item.id===event.currentTarget.value) ?? 0))}>{scans?.map((item,i)=><option key={item.id} value={item.id}>{i+1} · {item.types.join(' / ') || 'Other'}{item.comment && ` · ${item.comment}`}</option>)}</select></label>
      </> : <div className="physical-fallback"><AlbumArtwork album={album} size={500} priority/><p>{result.isError ? 'Could not check which scans are available.' : 'No approved scans to display.'}</p></div>}
    </>}
    {art && <details className="physical-coverage"><summary>Edition scan coverage</summary><dl>{([['Front', Boolean(art.front)], ['Back', Boolean(art.back)], ['Disc', Boolean(art.disc)], ['Booklet', art.booklet.some(item => !item.front && !item.types.includes('Front'))], ['Tray', art.tray.length > 0], ['Spine', art.spine.length > 0]] as const).map(([label,available]) => <div key={label}><dt>{label}</dt><dd>{available ? 'Scan listed' : 'Not available'}</dd></div>)}</dl><p>Listed scans may still fail to load. Spine scans can be viewed in Original scans but are not mapped to the 3D model.</p></details>}
    <footer className="physical-notice">{cd ? 'Generic jewel case with edition artwork. One disc shown; scan alignment may vary.' : `Generic ${model === 'vinyl' ? 'vinyl sleeve and record' : 'cassette and case'}. ${textures.front ? 'Front uses an edition scan.' : 'Front uses representative album artwork when available.'}`} <a href={source} target="_blank" rel="noreferrer">Cover Art Archive / edition source ↗</a>{cd && <> · Model adapted from <a href="https://sketchfab.com/3d-models/cd-jewel-case-f6c8386e76e54918b551ebdd276479dd" target="_blank" rel="noreferrer">CD + Jewel Case</a> by <a href="https://sketchfab.com/bloobloo" target="_blank" rel="noreferrer">blue man group</a>, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>.</>}</footer>
  </section>;
}
