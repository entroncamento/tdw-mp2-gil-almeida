import { useEffect, useLayoutEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

// Restore only when returning to an already visited archive URL; changing filters
// or selecting another sleeve should not move the viewport.
export function useArchiveScroll() {
  const { pathname, search } = useLocation();
  const navigationType = useNavigationType();
  const previous = useRef(pathname);
  const positions = useRef(new Map<string, number>());
  const target = useRef<string | null>(null);
  const url = pathname + search;
  useEffect(() => {
    const old = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    return () => { window.history.scrollRestoration = old; };
  }, []);
  useLayoutEffect(() => {
    const oldPath = previous.current;
    previous.current = pathname;
    if (oldPath === pathname) return;
    const isArchive = pathname === "/" || pathname === "/library";
    const restore = isArchive && (navigationType === "POP" || oldPath.startsWith("/albums/"));
    const y = restore ? positions.current.get(url) ?? 0 : 0;
    target.current = y > 0 ? url : null;
    window.scrollTo({ top: y, behavior: "auto" });
    if (y === 0 || window.scrollY >= y - 2) { target.current = null; return; }
    // The previous list can be loading; stop on interaction or after a short bound.
    let observer: ResizeObserver | undefined;
    let timer: number | undefined;
    const stop = () => { observer?.disconnect(); window.clearTimeout(timer); window.removeEventListener("wheel", stop); window.removeEventListener("touchstart", stop); window.removeEventListener("keydown", stop); window.removeEventListener("pointerdown", stop); target.current = null; };
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => { if (document.documentElement.scrollHeight - window.innerHeight >= y - 2) { window.scrollTo({ top: y, behavior: "auto" }); stop(); } });
      observer.observe(document.body);
    }
    timer = window.setTimeout(stop, 2500);
    window.addEventListener("wheel", stop, { passive: true }); window.addEventListener("touchstart", stop, { passive: true }); window.addEventListener("keydown", stop); window.addEventListener("pointerdown", stop);
    return stop;
  }, [pathname, search]);
  useEffect(() => {
    if (pathname !== "/" && pathname !== "/library") return;
    function remember() {
      if (target.current === url) return;
      positions.current.set(url, window.scrollY);
      if (positions.current.size > 60) positions.current.delete(positions.current.keys().next().value!);
    }
    remember();
    window.addEventListener("scroll", remember, { passive: true });
    return () => window.removeEventListener("scroll", remember);
  }, [pathname, search, url]);
}
