import { useEffect, useLayoutEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

// Restore visited archive positions; Explore also has distinct history entries
// for pagination on the same route.
export function useArchiveScroll() {
  const { pathname, search, key } = useLocation();
  const navigationType = useNavigationType();
  const previous = useRef({ pathname, key });
  const positions = useRef(new Map<string, number>());
  const exploreEntries = useRef(new Map<string, number>());
  const target = useRef<string | null>(null);
  const url = pathname + search;
  useEffect(() => {
    const old = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    return () => { window.history.scrollRestoration = old; };
  }, []);
  useLayoutEffect(() => {
    const old = previous.current;
    previous.current = { pathname, key };
    const sameExploreHistory = pathname === "/" && navigationType === "POP" && old.key !== key;
    if (old.pathname === pathname && !sameExploreHistory) return;
    const isArchive = pathname === "/" || pathname === "/library";
    const restore = isArchive && (navigationType === "POP" || old.pathname.startsWith("/albums/"));
    const saved = sameExploreHistory ? exploreEntries.current.get(key) : positions.current.get(url);
    if (sameExploreHistory && old.pathname === pathname && saved === undefined) return;
    const y = restore ? saved ?? 0 : 0;
    const results = restore && pathname === "/" ? document.querySelector(".prototype-explore .results") : null;
    const busy = () => results?.getAttribute("aria-busy") === "true";
    target.current = y > 0 ? key : null;
    if (y === 0 || !busy()) window.scrollTo({ top: y, behavior: "auto" });
    if (y === 0 || (!busy() && window.scrollY >= y - 2)) { target.current = null; return; }
    // The previous list can be loading; stop on interaction or after a short bound.
    let observer: ResizeObserver | undefined;
    let loadingObserver: MutationObserver | undefined;
    let timer: number | undefined;
    const stop = () => { observer?.disconnect(); loadingObserver?.disconnect(); window.clearTimeout(timer); window.removeEventListener("wheel", stop); window.removeEventListener("touchstart", stop); window.removeEventListener("keydown", stop); window.removeEventListener("pointerdown", stop); target.current = null; };
    const tryRestore = () => {
      if (busy() || (!results && document.documentElement.scrollHeight - window.innerHeight < y - 2)) return;
      window.scrollTo({ top: y, behavior: "auto" });
      stop();
    };
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(tryRestore);
      observer.observe(document.body);
    }
    if (results && busy()) {
      loadingObserver = new MutationObserver(tryRestore);
      loadingObserver.observe(results, { attributeFilter: ["aria-busy"] });
    } else {
      timer = window.setTimeout(stop, 2500);
    }
    window.addEventListener("wheel", stop, { passive: true }); window.addEventListener("touchstart", stop, { passive: true }); window.addEventListener("keydown", stop); window.addEventListener("pointerdown", stop);
    return stop;
  }, [key, pathname, url, navigationType]);
  useLayoutEffect(() => {
    if (pathname !== "/" && pathname !== "/library") return;
    function remember() {
      if (target.current === key) return;
      positions.current.set(url, window.scrollY);
      if (positions.current.size > 60) positions.current.delete(positions.current.keys().next().value!);
      if (pathname === "/") {
        exploreEntries.current.set(key, window.scrollY);
        if (exploreEntries.current.size > 60) exploreEntries.current.delete(exploreEntries.current.keys().next().value!);
      }
    }
    remember();
    window.addEventListener("scroll", remember, { passive: true });
    return () => window.removeEventListener("scroll", remember);
  }, [key, pathname, url]);
}
