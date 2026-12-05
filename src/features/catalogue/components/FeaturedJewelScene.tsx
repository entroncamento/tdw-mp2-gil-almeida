import { useEffect, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { MathUtils, SRGBColorSpace, TextureLoader, type Group, type Texture } from "three";
import { ScanPlane, StudioLighting, useJewelParts } from "../../albums/components/PhysicalRecordScene";

export type JewelTurn = { requested: boolean; pointerX: number; pointerY: number; invalidate?: () => void };
type Props = { cover: string; turn: JewelTurn; onReady: () => void; onLost: () => void };

const TURN_SECONDS = 1.65;
const REST_YAW = -.14;
const MAX_TILT = MathUtils.degToRad(7);

function FeaturedCase({ cover, turn, onReady, onLost }: Props) {
  const parts = useJewelParts();
  const [texture, setTexture] = useState<Texture>();
  useEffect(() => {
    let active = true;
    const loaded = new TextureLoader().setCrossOrigin("anonymous").load(cover, next => {
      if (!active) {
        next.dispose();
        return;
      }
      next.colorSpace = SRGBColorSpace;
      next.anisotropy = 4;
      setTexture(next);
    }, undefined, () => { if (active) onLost(); });
    return () => {
      active = false;
      loaded.dispose();
    };
  }, [cover, onLost]);
  const tilt = useRef<Group>(null);
  const root = useRef<Group>(null);
  const elapsed = useRef<number | null>(null);
  const readyFrame = useRef<number | null>(null);
  const reportedReady = useRef(false);
  const { gl, invalidate } = useThree();

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const reset = () => {
      if (!reduced.matches) return;
      elapsed.current = null;
      turn.requested = false;
      turn.pointerX = 0;
      turn.pointerY = 0;
      tilt.current?.rotation.set(0, 0, 0);
      if (root.current) root.current.rotation.y = REST_YAW;
      invalidate();
    };
    reduced.addEventListener("change", reset);
    gl.domElement.addEventListener("webglcontextlost", onLost);
    turn.invalidate = invalidate;
    if (turn.requested) invalidate();
    return () => {
      reduced.removeEventListener("change", reset);
      gl.domElement.removeEventListener("webglcontextlost", onLost);
      turn.invalidate = undefined;
      if (readyFrame.current !== null) cancelAnimationFrame(readyFrame.current);
      readyFrame.current = null;
    };
  }, [gl, invalidate, onLost, turn]);

  useFrame((_, delta) => {
    if (!root.current || !tilt.current || !texture) return;
    const dt = Math.min(delta, .05);
    const targetX = -turn.pointerY * MAX_TILT;
    const targetY = turn.pointerX * MAX_TILT;
    const rotation = tilt.current.rotation;
    rotation.x = Math.abs(rotation.x - targetX) < .001 ? targetX : MathUtils.damp(rotation.x, targetX, 10, dt);
    rotation.y = Math.abs(rotation.y - targetY) < .001 ? targetY : MathUtils.damp(rotation.y, targetY, 10, dt);
    if (rotation.x !== targetX || rotation.y !== targetY) invalidate();
    if (turn.requested) {
      turn.requested = false;
      if (elapsed.current === null) elapsed.current = 0;
    }
    if (elapsed.current === null) return;

    const time = Math.min(elapsed.current + dt, TURN_SECONDS);
    const progress = MathUtils.smootherstep(time, 0, TURN_SECONDS);
    root.current.rotation.y = REST_YAW + progress * Math.PI * 2;
    if (time === TURN_SECONDS) {
      root.current.rotation.y = REST_YAW;
      elapsed.current = null;
    } else {
      elapsed.current = time;
      invalidate();
    }
  });

  return <group ref={tilt}><group ref={root} rotation={[.09, REST_YAW, 0]}>
    <primitive object={parts.base} dispose={null} />
    <group position={[.065, 0, .013]}><primitive object={parts.disc} dispose={null} /></group>
    <group position={[-.715, 0, .046]}>
      <primitive object={parts.lid} dispose={null} />
      <group position={[.7771875, 0, .025]}>
        <primitive object={parts.booklet} dispose={null} />
        {texture && <ScanPlane texture={texture} size={[1.285, 1.280]} at={[0, 0, .002]} onAfterRender={() => {
          if (reportedReady.current || readyFrame.current !== null) return;
          readyFrame.current = requestAnimationFrame(() => {
            readyFrame.current = null;
            reportedReady.current = true;
            onReady();
          });
        }} />}
      </group>
    </group>
  </group></group>;
}

export default function FeaturedJewelScene(props: Props) {
  return <Canvas frameloop="demand" dpr={[1, 1.5]} fallback={null}
    camera={{ position: [0, 0, 2.95], fov: 34, near: .1, far: 20 }}
    gl={{ alpha: true, antialias: true }} onCreated={({ gl }) => gl.setClearAlpha(0)}>
    <StudioLighting />
    <ambientLight intensity={.16} />
    <directionalLight position={[3, 4, 5]} intensity={1} />
    <directionalLight position={[-3, 1, 3]} intensity={.35} color="#e0e5eb" />
    <FeaturedCase {...props} />
  </Canvas>;
}
