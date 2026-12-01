export type MotionRect = { x: number; y: number; width: number; height: number };

export function coverTransform(from: MotionRect, to: MotionRect): string | null {
  if (![from, to].every(r => [r.x, r.y, r.width, r.height].every(Number.isFinite) && r.width > 0 && r.height > 0)) return null;
  return `translate(${to.x - from.x}px, ${to.y - from.y}px) scale(${to.width / from.width}, ${to.height / from.height})`;
}

export function isPlainNavigation(event: { button: number; defaultPrevented: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }) {
  return !event.defaultPrevented && event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
}

let cancelCurrent: (() => void) | undefined;

export function recordCover(id: string, side: 'grid' | 'detail'): HTMLElement | undefined {
  const anchor = Array.from(document.querySelectorAll<HTMLElement>('[data-record-cover]')).find(el => el.dataset.recordCover === id && el.dataset.recordSide === side);
  return side === 'detail' ? anchor?.querySelector<HTMLElement>('.physical-stage, .artwork') ?? anchor : anchor;
}

// One transient, non-interactive image. Never delay navigation or fetch catalogue data.
export function flyRecord(source: HTMLElement | null, id: string, destination: string, side: 'grid' | 'detail', fallbackUrl?: string | null) {
  cancelCurrent?.();
  if (!source || window.matchMedia('(prefers-reduced-motion: reduce)').matches || typeof source.animate !== 'function') return;
  const from = source.getBoundingClientRect();
  if (!coverTransform(from, from)) return;
  const existing = source.querySelector<HTMLImageElement>('img');
  const url = existing?.complete && existing.naturalWidth ? existing.currentSrc || existing.src : fallbackUrl;
  if (!url) return;
  const image = new Image();
  image.src = url;
  // The cover must already be decoded/cached. Never hold navigation for artwork.
  if (!image.complete || !image.naturalWidth) return;
  const start = window.location.pathname + window.location.search;
  const overlay = document.createElement('div');
  overlay.className = 'record-flight';
  overlay.setAttribute('aria-hidden', 'true');
  overlay.style.left = `${from.x}px`; overlay.style.top = `${from.y}px`;
  overlay.style.width = `${from.width}px`; overlay.style.height = `${from.height}px`;
  image.alt = ''; overlay.append(image); document.body.append(overlay);
  let frame = 0, revealTimer = 0, animation: Animation | undefined, target: HTMLElement | undefined;
  let done = false;
  const media = window.matchMedia('(prefers-reduced-motion: reduce)');
  function cleanup() {
    if (done) return;
    done = true;
    cancelAnimationFrame(frame); window.clearTimeout(timeout); window.clearTimeout(revealTimer);
    animation?.cancel(); target?.classList.remove('record-flight-target'); overlay.remove();
    media.removeEventListener('change', cleanup);
    window.removeEventListener('popstate', cleanup);
    if (cancelCurrent === cleanup) cancelCurrent = undefined;
  }
  const timeout = window.setTimeout(cleanup, 1500);
  cancelCurrent = cleanup;
  media.addEventListener('change', cleanup);
  window.addEventListener('popstate', cleanup);
  let stableFrames = 0;
  function seek() {
    const path = window.location.pathname + window.location.search;
    if (path !== start && path !== destination) { cleanup(); return; }
    const candidate = path === destination ? recordCover(id, side) : undefined;
    // Give archive scroll restoration a paint before measuring its destination.
    if (!candidate || ++stableFrames < 3) { frame = requestAnimationFrame(seek); return; }
    const to = candidate.getBoundingClientRect();
    const transform = coverTransform(from, to);
    if (!transform || to.bottom <= 0 || to.top >= window.innerHeight) { cleanup(); return; }
    target = candidate;
    target.classList.add('record-flight-target');
    animation = overlay.animate([
      { transform: 'none', opacity: 1 },
      { transform, opacity: 1, offset: .78 },
      { transform, opacity: 0 },
    ], { duration: 460, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' });
    // Reveal the real image before the final overlay fade.
    revealTimer = window.setTimeout(() => target?.classList.remove('record-flight-target'), 310);
    animation.finished.then(cleanup, cleanup);
  }
  frame = requestAnimationFrame(seek);
}
