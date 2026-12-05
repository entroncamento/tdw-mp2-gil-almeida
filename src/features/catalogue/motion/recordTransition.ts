export type MotionRect = { x: number; y: number; width: number; height: number };

// Fit the actual image inside a slot without stretching non-square scans.
export function containRect(slot: MotionRect, imageWidth: number, imageHeight: number): MotionRect | null {
  if (![slot.x, slot.y, slot.width, slot.height, imageWidth, imageHeight].every(Number.isFinite) || Math.min(slot.width, slot.height, imageWidth, imageHeight) <= 0) return null;
  const scale = Math.min(slot.width / imageWidth, slot.height / imageHeight);
  const width = imageWidth * scale, height = imageHeight * scale;
  return { x: slot.x + (slot.width - width) / 2, y: slot.y + (slot.height - height) / 2, width, height };
}

export function stableRect(a: MotionRect, b: MotionRect): boolean {
  return (["x", "y", "width", "height"] as const).every(key => Math.abs(a[key] - b[key]) <= 0.5);
}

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
  const existing = source.querySelector<HTMLImageElement>('img');
  const url = existing?.complete && existing.naturalWidth ? existing.currentSrc || existing.src : fallbackUrl;
  if (!url) return;
  const image = new Image();
  image.src = url;
  // The cover must already be decoded/cached. Never hold navigation for artwork.
  if (!image.complete || !image.naturalWidth) return;
  const sourceSlot = existing?.complete && existing.naturalWidth ? existing.getBoundingClientRect() : source.getBoundingClientRect();
  const fittedSource = containRect(sourceSlot, image.naturalWidth, image.naturalHeight);
  if (!fittedSource) return;
  const from: MotionRect = fittedSource;
  const imageWidth = image.naturalWidth, imageHeight = image.naturalHeight;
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
    window.removeEventListener('resize', cleanup);
    window.removeEventListener('scroll', cleanup, true);
    if (cancelCurrent === cleanup) cancelCurrent = undefined;
  }
  const timeout = window.setTimeout(cleanup, 1500);
  cancelCurrent = cleanup;
  media.addEventListener('change', cleanup);
  window.addEventListener('popstate', cleanup);
  window.addEventListener('resize', cleanup);
  let stableFrames = 0;
  let previous: { element: HTMLElement; rect: MotionRect } | undefined;
  function seek() {
    const path = window.location.pathname + window.location.search;
    if (path !== start && path !== destination) { cleanup(); return; }
    const candidate = path === destination ? recordCover(id, side) : undefined;
    if (!candidate) {
      previous = undefined; stableFrames = 0;
      frame = requestAnimationFrame(seek); return;
    }
    const slot = candidate.getBoundingClientRect();
    // Scroll restoration and the preview-to-detail swap can move the target.
    // Restart the stability counter whenever the element or its bounds change.
    stableFrames = previous?.element === candidate && stableRect(previous.rect, slot) ? stableFrames + 1 : 1;
    previous = { element: candidate, rect: slot };
    if (stableFrames < 3) { frame = requestAnimationFrame(seek); return; }
    const to = containRect(slot, imageWidth, imageHeight);
    const transform = to && coverTransform(from, to);
    if (!to || !transform || slot.bottom <= 0 || slot.top >= window.innerHeight || slot.right <= 0 || slot.left >= window.innerWidth) { cleanup(); return; }
    target = candidate;
    // Keep the 3D canvas and its controls available. Only mask flat artwork,
    // never the focusable link itself, while the duplicate cover approaches.
    if (!candidate.classList.contains('physical-stage')) target.classList.add('record-flight-target');
    window.addEventListener('scroll', cleanup, { capture: true, passive: true });
    animation = overlay.animate([
      { transform: 'none', opacity: 1 },
      { transform, opacity: 1, offset: .72 },
      { transform, opacity: 0 },
    ], { duration: 420, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' });
    revealTimer = window.setTimeout(() => target?.classList.remove('record-flight-target'), 270);
    animation.finished.then(cleanup, cleanup);
  }
  frame = requestAnimationFrame(seek);
}
