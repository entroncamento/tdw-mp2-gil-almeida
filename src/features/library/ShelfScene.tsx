import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MODEL_URL, StudioLighting } from "../albums/components/PhysicalRecordScene";
import type { ShelfPointerMotion } from "./useShelfPointer";

type Copy = { key: string; cover?: string };
type Props = {
  copies: readonly Copy[];
  buttons: RefObject<Map<string, HTMLButtonElement>>;
  onFrame: (key: string, cover?: string) => void;
  onLost: () => void;
  pointer: ShelfPointerMotion;
};

const perspective = 1300;
const coverPlane = new THREE.PlaneGeometry(1, 1);
const flipY = new THREE.Matrix4().makeScale(1, -1, 1);

function shelfTextureCache() {
  const loader = new THREE.TextureLoader().setCrossOrigin("anonymous");
  const entries = new Map<string, { users: number; ready: Promise<THREE.Texture> }>();
  const dispose = (ready: Promise<THREE.Texture>) => { void ready.then(texture => texture.dispose(), () => {}); };
  return {
    acquire(url: string) {
      const entry = entries.get(url) ?? {
        users: 0,
        ready: loader.loadAsync(url).then(texture => {
          texture.colorSpace = THREE.SRGBColorSpace;
          texture.anisotropy = 4;
          return texture;
        }),
      };
      // Reinsertion marks this texture as recently used.
      entries.delete(url);
      entries.set(url, entry);
      entry.users++;
      return { ready: entry.ready, release() {
        entry.users--;
        for (const [key, candidate] of entries) {
          if (entries.size <= 32) break;
          if (candidate.users) continue;
          entries.delete(key);
          dispose(candidate.ready);
        }
      } };
    },
    clear() {
      for (const entry of entries.values()) dispose(entry.ready);
      entries.clear();
    },
  };
}

function JewelCase({ copy, source, textures, buttons, onFrame }: {
  copy: Copy; source: THREE.Object3D; textures: ReturnType<typeof shelfTextureCache>;
  buttons: Props["buttons"]; onFrame: Props["onFrame"];
}) {
  const pose = useRef<THREE.Group>(null);
  const shell = useRef<THREE.Group>(null);
  const matrix = useMemo(() => new THREE.Matrix4(), []);
  const drawFrame = useRef<number | null>(null);
  const lastReady = useRef<string | undefined>(undefined);
  const [cover, setCover] = useState<{ url: string; texture: THREE.Texture }>();
  const texture = cover?.url === copy.cover ? cover?.texture : undefined;
  const parts = useMemo(() => {
    function clone(name: string) {
      const part = source.getObjectByName(name);
      if (!part) throw new Error(`Jewel case model is missing ${name}`);
      // Clones share the GLB geometry and its plastic materials.
      return part.clone(true);
    }
    return { base: clone("BackShell"), lid: clone("FrontLid"), booklet: clone("Booklet"), disc: clone("CompactDisc") };
  }, [source]);

  useEffect(() => {
    const url = copy.cover;
    if (!url) return;
    let active = true;
    const lease = textures.acquire(url);
    void lease.ready.then(loaded => { if (active) setCover({ url, texture: loaded }); }, () => {});
    return () => { active = false; lease.release(); };
  }, [copy.cover, textures]);

  useLayoutEffect(() => () => {
    if (drawFrame.current !== null) cancelAnimationFrame(drawFrame.current);
    drawFrame.current = null;
    lastReady.current = undefined;
    onFrame(copy.key);
  }, [copy.key, copy.cover, onFrame]);

  useFrame(({ invalidate }) => {
    const element = buttons.current.get(copy.key);
    if (!pose.current || !shell.current) return;
    const style = element && getComputedStyle(element);
    pose.current.visible = Boolean(style && style.visibility !== "hidden" && texture);
    if (!element || !style || style.visibility === "hidden") return;
    const css = new DOMMatrixReadOnly(style.transform === "none" ? undefined : style.transform);
    // Both layers use a centred origin and the same perspective distance.
    // Undo the CSS box-centering translation, then convert from Y-down to Y-up.
    const width = element.offsetWidth;
    matrix.fromArray(css.toFloat64Array());
    matrix.elements[12] += width / 2;
    matrix.elements[13] += element.offsetHeight / 2;
    pose.current.matrix.copy(matrix).premultiply(flipY).multiply(flipY);
    pose.current.matrixWorldNeedsUpdate = true;
    shell.current.scale.setScalar(width * .56);
    if (element.getAnimations().some(animation => animation.playState === "running")) invalidate();
  });

  const image = texture?.image as { width: number; height: number } | undefined;
  const ratio = image ? image.width / image.height : 1;
  return <group ref={pose} matrixAutoUpdate={false} visible={false}>
    <group ref={shell} rotation={[.15, -.17, 0]}>
      <primitive object={parts.base} dispose={null} />
      <group position={[.065, 0, .013]}><primitive object={parts.disc} dispose={null} /></group>
      <group position={[-.715, 0, .046]}>
        <primitive object={parts.lid} dispose={null} />
        <group position={[.7771875, 0, .025]}>
          <primitive object={parts.booklet} dispose={null} />
          {texture && <mesh position={[0, 0, .002]}
            scale={[Math.min(1.285, 1.28 * ratio), Math.min(1.28, 1.285 / ratio), 1]}
            onAfterRender={() => {
              const url = copy.cover;
              if (!url || lastReady.current === url || drawFrame.current !== null) return;
              drawFrame.current = requestAnimationFrame(() => {
                drawFrame.current = null;
                lastReady.current = url;
                onFrame(copy.key, url);
              });
            }}>
            <primitive object={coverPlane} attach="geometry" />
            <meshBasicMaterial map={texture} toneMapped={false} />
          </mesh>}
        </group>
      </group>
    </group>
  </group>;
}

function ShelfObjects({ copies, buttons, onFrame, onLost, pointer }: Props) {
  const { scene } = useLoader(GLTFLoader, MODEL_URL);
  const textures = useMemo(shelfTextureCache, []);
  const { camera, size, gl, invalidate } = useThree();
  useLayoutEffect(() => pointer.attach(invalidate), [pointer, invalidate]);
  // Update the DOM poses before the individual models read them in this frame.
  useFrame(() => { if (pointer.advance()) invalidate(); }, -1);
  useEffect(() => () => textures.clear(), [textures]);
  useLayoutEffect(() => {
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.position.set(0, 0, perspective);
      camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(size.height / (2 * perspective)));
      camera.updateProjectionMatrix();
    }
    invalidate();
  }, [camera, size.height, invalidate]);
  useEffect(() => {
    gl.domElement.addEventListener("webglcontextlost", onLost);
    return () => gl.domElement.removeEventListener("webglcontextlost", onLost);
  }, [gl, onLost]);
  useLayoutEffect(() => { invalidate(); });
  return copies.map(copy => <JewelCase key={copy.key} copy={copy} source={scene} textures={textures} buttons={buttons} onFrame={onFrame} />);
}

export default function ShelfScene(props: Props) {
  return <Canvas frameloop="demand" dpr={[1, 1.5]} fallback={null}
    camera={{ near: 1, far: 4000, position: [0, 0, perspective] }} gl={{ alpha: true, antialias: true }}>
    <StudioLighting />
    <ambientLight intensity={.16} />
    <directionalLight position={[300, 400, 500]} intensity={1} />
    <directionalLight position={[-300, 100, 300]} intensity={.35} color="#e0e5eb" />
    <ShelfObjects {...props} />
  </Canvas>;
}
