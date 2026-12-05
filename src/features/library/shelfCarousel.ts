export function shelfWrap(index: number, total: number) {
  return total ? ((index % total) + total) % total : 0;
}

export function shelfDistance(index: number, selected: number, total: number, direction = 1) {
  const forward = shelfWrap(index - selected, total);
  if (forward * 2 === total) return direction < 0 ? -forward : forward;
  return forward * 2 > total ? forward - total : forward;
}

export function shelfPageOffset(index: number, size: number) {
  return Math.floor(index / size) * size;
}

export const shelfTrackSteps = 64;
export const shelfPreloadRadius = 4;
const trackCentre = shelfTrackSteps / 2;
const trackMargin = 12;

export function shelfTrackPosition(phase: number, step: number) {
  const top = Math.round(trackCentre * step);
  return { top, anchor: phase - top / step };
}

export function shelfTrackSample(top: number, step: number, anchor: number) {
  const phase = anchor + top / step;
  const atEdge = top <= trackMargin * step || top >= (shelfTrackSteps - trackMargin) * step;
  return { phase, recenter: atEdge ? shelfTrackPosition(phase, step) : null };
}

export function shelfPhaseOffset(phase: number, selected: number, total: number) {
  const rounded = Math.round(phase);
  return Math.max(-.5, Math.min(.5, shelfDistance(shelfWrap(rounded, total), selected, total) + phase - rounded));
}

export function shelfScrollTarget(index: number, phase: number, total: number, direction = 1) {
  const lap = Math.floor((phase - index) / total);
  const before = index + lap * total;
  const after = before + total;
  const difference = phase - before - (after - phase);
  return difference < 0 || (difference === 0 && direction < 0) ? before : after;
}

export function shelfNeighbourPages(index: number, total: number, size: number, currentOffset: number) {
  if (!total) return [];
  const steps = Array.from({ length: 2 * shelfPreloadRadius + 1 }, (_, step) => step - shelfPreloadRadius);
  return [...new Set(steps.map(step => shelfPageOffset(shelfWrap(index + step, total), size)))]
    .filter(offset => offset !== currentOffset);
}
