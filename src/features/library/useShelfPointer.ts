import { useEffect, useMemo, useRef, type RefObject } from "react";

type Point = { x: number; y: number };
const neutral = { x: 0, y: 0 };

export function shelfPointerVector(x: number, y: number): Point {
  const radius = Math.max(1, Math.hypot(x, y));
  return { x: x / radius, y: y / radius };
}

export function shelfPointerWeight(distance: number) {
  return 1 / (1 + 1.6 * Math.abs(distance));
}

export function dampShelfPointer(current: Point, target: Point, elapsed: number): Point {
  const blend = 1 - Math.exp(-Math.max(0, elapsed) / 95);
  const approach = (from: number, to: number) =>
    Math.abs(from - to) < .001 ? to : from + (to - from) * blend;
  return { x: approach(current.x, target.x), y: approach(current.y, target.y) };
}

function createMotion(scene: RefObject<HTMLDivElement | null>) {
  let target = neutral;
  let current = neutral;
  let previous: number | undefined;
  let fallbackFrame = 0;
  let renderer: (() => void) | undefined;

  function apply(point: Point) {
    const style = scene.current?.style;
    style?.setProperty("--shelf-pointer-x", String(point.x));
    style?.setProperty("--shelf-pointer-y", String(point.y));
  }

  function advance() {
    const time = performance.now();
    current = dampShelfPointer(current, target, previous === undefined ? 16 : Math.min(50, time - previous));
    apply(current);
    const moving = current.x !== target.x || current.y !== target.y;
    previous = moving ? time : undefined;
    return moving;
  }

  function wake() {
    if (renderer) renderer();
    else if (!fallbackFrame) {
      fallbackFrame = requestAnimationFrame(() => {
        fallbackFrame = 0;
        if (advance()) wake();
      });
    }
  }

  return {
    advance,
    attach(invalidate: () => void) {
      renderer = invalidate;
      cancelAnimationFrame(fallbackFrame);
      fallbackFrame = 0;
      wake();
      return () => {
        renderer = undefined;
        if (previous !== undefined) wake();
      };
    },
    point(next: Point) {
      target = next;
      wake();
    },
    reset() {
      target = current = neutral;
      previous = undefined;
      cancelAnimationFrame(fallbackFrame);
      fallbackFrame = 0;
      apply(neutral);
      renderer?.();
    },
  };
}

export type ShelfPointerMotion = ReturnType<typeof createMotion>;

export function useShelfPointer() {
  const scene = useRef<HTMLDivElement>(null);
  const motion = useMemo(() => createMotion(scene), []);
  useEffect(() => {
    const element = scene.current;
    if (!element) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const move = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || reduced.matches) return;
      const bounds = element.getBoundingClientRect();
      motion.point(shelfPointerVector(
        (event.clientX - bounds.left) / Math.max(1, bounds.width) * 2 - 1,
        (event.clientY - bounds.top) / Math.max(1, bounds.height) * 2 - 1,
      ));
    };
    const leave = () => { if (!reduced.matches) motion.point(neutral); };
    const reset = () => motion.reset();
    element.addEventListener("pointermove", move, { passive: true });
    element.addEventListener("pointerleave", leave);
    element.addEventListener("pointercancel", leave);
    window.addEventListener("blur", leave);
    reduced.addEventListener("change", reset);
    return () => {
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerleave", leave);
      element.removeEventListener("pointercancel", leave);
      window.removeEventListener("blur", leave);
      reduced.removeEventListener("change", reset);
      reset();
    };
  }, [motion]);
  return { scene, motion };
}
