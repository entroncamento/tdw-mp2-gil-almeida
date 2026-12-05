import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { SceneBoundary } from "../../albums/components/PhysicalRecordViewer";
import type { Album } from "../../../types/album";
import { getCoverArtUrl } from "../services/coverArt";
import { AlbumArtwork } from "./AlbumArtwork";
import type { JewelTurn } from "./FeaturedJewelScene";

const Scene = lazy(() => import("./FeaturedJewelScene"));

export function FeaturedJewelCase({ album }: { album: Album }) {
  const cover = getCoverArtUrl(album.id, 500);
  return cover
    ? <JewelPreview key={cover} album={album} cover={cover} />
    : <AlbumArtwork album={album} priority />;
}

function JewelPreview({ album, cover }: { album: Album; cover: string }) {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const turn = useMemo<JewelTurn>(() => ({ requested: false, pointerX: 0, pointerY: 0 }), []);
  const onReady = useCallback(() => setReady(true), []);
  const onLost = useCallback(() => setFailed(true), []);
  const showModel = ready && !failed;

  useEffect(() => {
    const canTrack = window.matchMedia("(any-hover: hover) and (prefers-reduced-motion: no-preference)");
    function resetPointer() {
      turn.pointerX = 0;
      turn.pointerY = 0;
      turn.invalidate?.();
    }
    function trackPointer(event: PointerEvent) {
      if (!canTrack.matches || event.pointerType !== "mouse") return;
      turn.pointerX = Math.max(-1, Math.min(1, event.clientX / window.innerWidth * 2 - 1));
      turn.pointerY = Math.max(-1, Math.min(1, event.clientY / window.innerHeight * 2 - 1));
      turn.invalidate?.();
    }
    function leaveWindow(event: PointerEvent) {
      if (event.pointerType === "mouse" && event.relatedTarget === null) resetPointer();
    }

    window.addEventListener("pointermove", trackPointer, { passive: true });
    window.addEventListener("pointerout", leaveWindow);
    window.addEventListener("blur", resetPointer);
    canTrack.addEventListener("change", resetPointer);
    return () => {
      window.removeEventListener("pointermove", trackPointer);
      window.removeEventListener("pointerout", leaveWindow);
      window.removeEventListener("blur", resetPointer);
      canTrack.removeEventListener("change", resetPointer);
    };
  }, [turn]);

  return <div
    className="featured-jewel"
    data-model-ready={showModel ? "true" : undefined}
    onPointerEnter={event => {
      if (event.pointerType !== "mouse" || !window.matchMedia("(any-hover: hover) and (prefers-reduced-motion: no-preference)").matches) return;
      turn.requested = true;
      turn.invalidate?.();
    }}
    onPointerLeave={() => { turn.requested = false; }}
  >
    <AlbumArtwork album={album} priority />
    {!failed && <div className="featured-jewel-canvas" aria-hidden="true">
      <SceneBoundary fallback={null}><Suspense fallback={null}>
        <Scene cover={cover} turn={turn} onReady={onReady} onLost={onLost} />
      </Suspense></SceneBoundary>
    </div>}
  </div>;
}
