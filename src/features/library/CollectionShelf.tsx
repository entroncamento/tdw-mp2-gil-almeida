import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { flyRecord, isPlainNavigation } from "../catalogue/motion/recordTransition";
import type { Album } from "../../types/album";
import { PhysicalRecordViewer, SceneBoundary } from "../albums/components/PhysicalRecordViewer";
import { ActionDialog } from "../../components/ui/ActionDialog";
import { libraryReturnPath } from "../../types/navigation";
import { shelfCoverSources, shelfCopyKey, shelfSelectionParams } from "./shelfPresentation";
import type { LibraryRecord } from "./libraryApi";
import { inspectableEdition, shelfIndex, spineInk } from "./shelf";
import { neutralSpine, sampleSpineColour } from "./spineArtwork";
import { shelfDistance, shelfPreloadRadius, shelfScrollTarget, shelfTrackPosition, shelfTrackSample, shelfTrackSteps, shelfWrap } from "./shelfCarousel";
import { shelfPose, shelfStride, shelfTranslation } from "./shelfSpacing";
import { shelfPointerWeight, useShelfPointer } from "./useShelfPointer";

export function ShelfCover({ album, editionId, active = false, onVisibleCover }: { album: Album; editionId?: string; active?: boolean; onVisibleCover?: (url?: string) => void }) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<string | null>(null);
  const sources = shelfCoverSources(album.id, editionId);
  const source = sources[attempt];
  return <span className="optical-cover" data-record-cover={active && source && loaded === source.url ? String(album.id) : undefined} data-record-side="grid">
    {source ? <><img key={source.url} src={source.url} alt="" decoding="async" onLoad={() => {
      setLoaded(source.url);
      onVisibleCover?.(source.url);
    }} onError={() => {
      onVisibleCover?.();
      setAttempt(current => Math.max(current, attempt + 1));
    }}/><span className="optical-cover-source">{loaded === source.url ? source.kind === "edition" ? "Edition front" : "Album artwork" : "Loading artwork"}</span></> : <span className="optical-cover-placeholder">{album.title}<small>{sources.length ? "Artwork unavailable" : "Demo copy"}</small></span>}
  </span>;
}

const ShelfScene = lazy(() => import("./ShelfScene"));

function ShelfCaseArtwork({ entry, active, rendered, reportCover }: {
  entry: LibraryRecord; active: boolean; rendered?: string; reportCover: (key: string, cover?: string) => void;
}) {
  const [cover, setCover] = useState<string>();
  const editionId = entry.edition?.id;
  const modelReady = Boolean(cover && rendered === cover);
  const onVisibleCover = useCallback((url?: string) => {
    setCover(url);
    reportCover(entry.key, url);
  }, [entry.key, reportCover]);
  const colour = useQuery({
    queryKey: ["shelf-spine-colour", cover],
    queryFn: () => sampleSpineColour(cover!),
    enabled: Boolean(cover),
    staleTime: Infinity,
  }).data ?? neutralSpine;

  return <>
    <span className="physical-stack-object" data-model-ready={modelReady} data-record-cover={active ? String(entry.album.id) : undefined} data-record-side="grid">
      <span className="physical-stack-flat">
        <ShelfCover album={entry.album} editionId={editionId} onVisibleCover={onVisibleCover} />
      </span>
    </span>
    <span className="physical-stack-spine" style={{ backgroundColor: colour, color: spineInk(colour) }}>
      <strong>{entry.album.title}</strong>
      {entry.catalogueNumbers?.[0] && <small>{entry.catalogueNumbers[0]}</small>}
    </span>
  </>;
}

type ShelfPagination = {
  offset: number;
  total: number;
  indexed: { index: number; entry: LibraryRecord }[];
  resolve: (index: number) => Promise<{ key: string; offset: number }>;
};

export function CollectionShelf({ entries, actions, pagination }: {
  entries: LibraryRecord[]; actions?: (entry: LibraryRecord) => ReactNode; pagination?: ShelfPagination;
}) {
  const [params, setParams] = useSearchParams();
  const requestedCopy = params.get("copy");
  const selected = shelfCopyKey(entries, requestedCopy);
  const localIndex = shelfIndex(entries, selected);
  const entry = entries[localIndex];
  const offset = pagination?.offset ?? 0;
  const total = pagination?.total ?? entries.length;
  const index = offset + localIndex;
  const indexed = pagination?.indexed ?? entries.map((entry, index) => ({ index, entry }));
  const [travelDirection, setTravelDirection] = useState(1);
  const [phase, setPhase] = useState(index);
  const scrollAnchor = useRef(0);
  const lastPhase = useRef(index);
  const [covers, setCovers] = useState<Record<string, string | undefined>>({});
  const [rendered, setRendered] = useState<Record<string, string | undefined>>({});
  const [webglLost, setWebglLost] = useState(false);
  const reportCover = useCallback((key: string, cover?: string) => {
    setCovers(current => current[key] === cover ? current : { ...current, [key]: cover });
  }, []);
  const reportFrame = useCallback((key: string, cover?: string) => {
    setRendered(current => current[key] === cover ? current : { ...current, [key]: cover });
  }, []);
  const disableWebgl = useCallback(() => setWebglLost(true), []);
  const nearby = indexed.filter(item => Math.abs(shelfDistance(item.index, index, total, travelDirection)) <= shelfPreloadRadius);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState(false);
  const running = useRef(false);
  const mounted = useRef(false);
  const gesture = useRef<{ id: number; x: number; y: number } | null>(null);
  const suppressClick = useRef(false);
  const focusKey = useRef<string | null>(null);
  const [inspected, setInspected] = useState<string | null>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const track = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const pointer = useShelfPointer();
  const [spacing, setSpacing] = useState({ stride: shelfStride(510, false), mobile: false });
  const openAlbum = useRef<HTMLAnchorElement>(null);
  const returnTo = libraryReturnPath(`?${shelfSelectionParams(params, selected, false)}`);
  const inspection = entries.find(item => item.key === inspected);
  const edition = inspectableEdition(inspection?.edition);

  useLayoutEffect(() => {
    const viewport = track.current;
    if (!viewport) return;
    const narrow = window.matchMedia("(max-width: 620px)");
    const measure = () => {
      const mobile = narrow.matches;
      const width = Math.min(viewport.clientWidth * (mobile ? .72 : .74), mobile ? 370 : 510);
      setSpacing({ stride: shelfStride(width, mobile), mobile });
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(viewport);
    narrow.addEventListener("change", measure);
    return () => { resize.disconnect(); narrow.removeEventListener("change", measure); };
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useLayoutEffect(() => {
    if (selected !== null && requestedCopy !== selected) {
      setParams(current => shelfSelectionParams(current, selected, false), { replace: true });
    }
    if (selected && focusKey.current === selected) {
      buttons.current.get(selected)?.focus({ preventScroll: true });
      focusKey.current = null;
    }
  }, [selected, requestedCopy, setParams]);

  function scrollMetrics() {
    const viewport = track.current;
    if (!viewport) return;
    const step = parseFloat(getComputedStyle(viewport).getPropertyValue("--shelf-step")) || 168;
    return { viewport, step, ...shelfTrackSample(viewport.scrollTop, step, scrollAnchor.current) };
  }

  function centreScroll(viewport: HTMLDivElement, step: number, position: ReturnType<typeof shelfTrackPosition>) {
    // Keep the logical phase unchanged even if the browser rounds scrollTop.
    viewport.scrollTop = position.top;
    scrollAnchor.current = position.anchor + (position.top - viewport.scrollTop) / step;
  }

  const alignInitialScroll = useEffectEvent(() => {
    const metrics = scrollMetrics();
    if (total < 2 || !metrics) return;
    centreScroll(metrics.viewport, metrics.step, shelfTrackPosition(index, metrics.step));
    lastPhase.current = index;
    setPhase(index);
  });

  const updateFromScroll = useEffectEvent(() => {
    const metrics = scrollMetrics();
    if (total < 2 || !metrics) return;
    if (metrics.recenter) centreScroll(metrics.viewport, metrics.step, metrics.recenter);
    const direction = metrics.phase < lastPhase.current ? -1 : metrics.phase > lastPhase.current ? 1 : travelDirection;
    lastPhase.current = metrics.phase;
    setPhase(metrics.phase);
    const target = shelfWrap(Math.round(metrics.phase), total);
    if (target !== index) void choose(target, direction, false, false);
  });

  useLayoutEffect(() => {
    alignInitialScroll();
    const viewport = track.current;
    if (!viewport || total < 2) return;
    const controller = new AbortController();
    let frame = 0;
    function queue() { cancelAnimationFrame(frame); frame = requestAnimationFrame(updateFromScroll); }
    const resize = () => {
      const step = parseFloat(getComputedStyle(viewport).getPropertyValue("--shelf-step")) || 168;
      centreScroll(viewport, step, shelfTrackPosition(lastPhase.current, step));
    };
    viewport.addEventListener("scroll", queue, { passive: true, signal: controller.signal });
    window.addEventListener("resize", resize, { signal: controller.signal });
    return () => { controller.abort(); cancelAnimationFrame(frame); };
  }, [total]);

  useEffect(() => { updateFromScroll(); }, [index]);

  if (!entry) return null;
  async function choose(next: number, direction: number, focus = false, moveScroll = true) {
    if (total < 2 || running.current) return;
    const target = shelfWrap(next, total);
    if (target === index) return;
    running.current = true;
    setError(false);
    try {
      let key = entries[target - offset]?.key;
      let nextOffset = offset;
      if (!key && pagination) {
        setWaiting(true);
        ({ key, offset: nextOffset } = await pagination.resolve(target));
      }
      if (!key || !mounted.current) return;
      if (focus) focusKey.current = key;
      const metrics = moveScroll && scrollMetrics();
      if (metrics) {
        const targetPhase = shelfScrollTarget(target, metrics.phase, total, direction);
        centreScroll(metrics.viewport, metrics.step, shelfTrackPosition(targetPhase, metrics.step));
        lastPhase.current = targetPhase;
        setPhase(targetPhase);
      }
      setTravelDirection(direction);
      setParams(current => {
        const updated = shelfSelectionParams(current, key, false);
        if (nextOffset) updated.set("offset", String(nextOffset)); else updated.delete("offset");
        return updated;
      }, { replace: true });
    } catch {
      if (mounted.current) setError(true);
    } finally {
      running.current = false;
      if (mounted.current) setWaiting(false);
    }
  }

  function keyboard(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === "Enter") {
      event.preventDefault();
      openAlbum.current?.click();
    } else if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      const direction = ["ArrowLeft", "ArrowUp", "End"].includes(event.key) ? -1 : 1;
      const target = event.key === "Home" ? 0 : event.key === "End" ? total - 1 : index + direction;
      void choose(target, direction, true);
    }
  }

  function startGesture(event: PointerEvent<HTMLDivElement>) {
    suppressClick.current = false;
    if (!event.isPrimary || event.button !== 0 || total < 2) return;
    gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
  }
  function finishGesture(event: PointerEvent<HTMLDivElement>) {
    const start = gesture.current;
    gesture.current = null;
    if (start?.id !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) < 38 || Math.abs(dx) < Math.abs(dy) * 1.3) return;
    suppressClick.current = true;
    const direction = dx > 0 ? -1 : 1;
    void choose(index + direction, direction);
  }
  function animateOpen(event: React.MouseEvent<HTMLAnchorElement>) {
    if (!isPlainNavigation(event)) return;
    const cover = stage.current?.querySelector<HTMLElement>(".physical-stack-case[aria-pressed=true] .physical-stack-object");
    const fallback = shelfCoverSources(entry.album.id, entry.edition?.id)[0]?.url;
    flyRecord(cover ?? null, String(entry.album.id), `/albums/${entry.album.id}`, "detail", fallback);
  }

  return <>
    <section className="export-shelf-track" style={{ "--shelf-steps": total > 1 ? shelfTrackSteps : 0 } as CSSProperties} aria-label="Collection shelf">
      <div className="physical-stack" ref={stage}>
        <div className="export-shelf-scroll" ref={track} data-loop={total > 1}>
        <div className="export-shelf-objects" ref={pointer.scene} onPointerDown={startGesture} onPointerUp={finishGesture}
          onPointerCancel={() => { gesture.current = null; }} onClickCapture={event => {
            if (suppressClick.current && event.detail > 0) { event.stopPropagation(); suppressClick.current = false; }
          }}>
          <span className="physical-stack-word" aria-hidden="true">PHYSICAL</span>
          {total > 1 && <p className="export-shelf-instruction">Scroll to browse · Swipe or use arrow keys</p>}
          {!webglLost && <div className="physical-stack-webgl" aria-hidden="true">
            <SceneBoundary fallback={null}><Suspense fallback={null}>
              <ShelfScene copies={nearby.map(({ entry: item }) => ({ key: item.key, cover: covers[item.key] }))}
                buttons={buttons} onFrame={reportFrame} onLost={disableWebgl} pointer={pointer.motion} />
            </Suspense></SceneBoundary>
          </div>}
          {nearby.map(({ entry: item, index: i }) => {
          const distance = shelfDistance(i, phase, total, travelDirection);
          const depth = Math.abs(distance);
          const visible = depth <= 2.5;
          const active = i === index;
          const direction = distance < 0 ? -1 : 1;
          const pose = shelfPose(distance, spacing.mobile);
          const translation = shelfTranslation(distance, spacing.mobile, spacing.stride);
          const style = {
            "--scene-x": `${translation.x}px`,
            "--scene-y": `${translation.y}px`, "--scene-z": `${pose.z}px`,
            "--scene-rx": `${pose.rx}deg`, "--scene-ry": `${pose.ry}deg`,
            "--scene-rz": `${pose.rz}deg`, "--shelf-scale": pose.scale,
            "--shelf-pointer-weight": shelfPointerWeight(distance),
            zIndex: active ? 200 : Math.round(100 - depth * 10),
            visibility: visible ? undefined : "hidden",
          } as CSSProperties;
          return <button type="button" key={item.key} className="physical-stack-case" style={style}
            ref={node => { if (node) buttons.current.set(item.key, node); else buttons.current.delete(item.key); }}
            tabIndex={active ? 0 : -1} aria-pressed={active} onClick={() => void choose(i, direction, true)}
            onKeyDown={keyboard}
            aria-label={`Select ${item.album.title}, copy ${i + 1} of ${total}`}>
            <ShelfCaseArtwork key={String(item.edition?.id)} entry={item} active={active} reportCover={reportCover} rendered={webglLost ? undefined : rendered[item.key]} />
          </button>;
        })}</div>
        </div>
        <div className="export-shelf-caption">
          <div aria-live="polite"><span>Selected / {entry.catalogueNumbers?.[0] ?? `#${entry.key}`}</span><h2>{entry.album.title}</h2>
            <p>{[entry.album.artist, entry.edition?.date?.slice(0, 4) || entry.album.year, entry.formats?.join(" / "), entry.edition?.country].filter(Boolean).join(" · ")}</p></div>
          <Link ref={openAlbum} className="auth-submit" to={`/albums/${entry.album.id}`} state={{ returnTo, previewAlbum: entry.album, collectionEdition: entry.edition?.id }} onClick={animateOpen}>Open album <span aria-hidden="true">→</span></Link>
          {total > 1 && <div className="export-shelf-step">
            <button type="button" aria-disabled={waiting} onClick={() => void choose(index - 1, -1)} aria-label="Previous copy">&larr;</button>
            <span aria-live="polite">{String(index + 1).padStart(2, "0")} / {total}</span>
            <button type="button" aria-disabled={waiting} onClick={() => void choose(index + 1, 1)} aria-label="Next copy">&rarr;</button>
          </div>}
          {waiting && <p role="status">Loading copy...</p>}
          {error && <p role="alert">Could not load the copy. Try again.</p>}
        </div>
      </div>
    </section>
    <details className="shelf-copy-details">
      <summary>Copy details and actions</summary>
      <dl className="metadata-list"><div><dt>Edition</dt><dd>{entry.detail}</dd></div><div><dt>Acquired</dt><dd>{entry.acquiredOn ?? "Not recorded"}</dd></div><div><dt>Notes</dt><dd className="copy-notes">{entry.notes || "No notes"}</dd></div></dl>
      <div className="optical-copy-actions">
        {inspectableEdition(entry.edition) && <button className="auth-secondary" type="button" onClick={() => setInspected(entry.key)}>Inspect this CD ↗</button>}
      </div>
      {actions && <div key={entry.key}>{actions(entry)}</div>}
    </details>
    {inspection && edition && <ActionDialog className="optical-inspect-dialog" title={`${inspection.album.title} — physical copy`} onClose={() => setInspected(null)}><PhysicalRecordViewer key={`${inspection.key}:${edition.id}`} album={inspection.album} edition={edition}/></ActionDialog>}
  </>;
}
