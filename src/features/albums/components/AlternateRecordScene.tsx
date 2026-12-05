import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber";
import { CanvasTexture, MathUtils, Group, type PerspectiveCamera, type Texture } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { StudioLighting, useScan, type RecordPointerTilt, type ScanStatus } from "./PhysicalRecordScene";

import { FRONT_ANGLE } from "../physicalGesture";

type Props = {
  format: "vinyl" | "cassette";
  rotation: [number, number];
  extracted: boolean;
  onMediaHit: (pointerId: number) => void;
  reduced: boolean;
  title: string;
  front?: string;
  back?: string;
  onTexture: (slot: string, status: ScanStatus) => void;
  pointerTilt?: RecordPointerTilt;
  fallback: ReactNode;
};

const models = {
  vinyl: { path: "vinyl-sleeve.glb", x: -.35, front: .066, back: -.007, size: [1.49, 1.49] as [number, number] },
  cassette: { path: "cassette-package.glb", x: -.57, front: .057, back: -.077, size: [.97, 1.37] as [number, number] },
};
const maxTilt = MathUtils.degToRad(7);

function PackageArtwork({ texture, size, x, z, back = false }: {
  texture: Texture; size: [number, number]; x: number; z: number; back?: boolean;
}) {
  const image = texture.image as { width?: number; height?: number } | undefined;
  const ratio = image?.width && image?.height ? image.width / image.height : 1;
  return <mesh position={[x, 0, z]} rotation={[0, back ? Math.PI : 0, 0]}>
    <planeGeometry args={[Math.min(size[0], size[1] * ratio), Math.min(size[1], size[0] / ratio)]} />
    <meshBasicMaterial map={texture} toneMapped={false} />
  </mesh>;
}

function Packaging({ format, front, back, rotation, reduced, title, pointerTilt, onTexture, extracted, onMediaHit }: Props) {
  const model = models[format];
  const { scene } = useLoader(GLTFLoader, `${import.meta.env.BASE_URL}models/${model.path}`);
  const { object, media } = useMemo(() => {
    const object = scene.clone(true);
    const media = new Group();
    if (format === "cassette") media.position.set(.513, -.17, .145);
    const isPackaging = (name: string) => format === "vinyl"
      ? name === "Sleeve" || name === "Folded_spine"
      : name === "Cassette_case" || name === "Case_hinge" || name.startsWith("Case_rim");

    object.add(media);
    for (const part of [...object.children]) {
      if (part !== media && !isPackaging(part.name)) media.attach(part);
    }
    return { object, media };
  }, [scene, format]);
  const frontTexture = useScan(front, "FRONT ART UNAVAILABLE", "front", onTexture, title);
  const backTexture = useScan(back, "BACK SCAN UNAVAILABLE", "back", onTexture);
  const root = useRef<Group>(null);
  const hover = useRef<Group>(null);
  const { camera, size, invalidate } = useThree();

  useEffect(() => {
    const perspective = camera as PerspectiveCamera;
    perspective.zoom = 1.15 * Math.min(1, size.width / Math.max(1, size.height));
    perspective.updateProjectionMatrix();
    invalidate();
  }, [camera, size.width, size.height, invalidate]);
  useEffect(() => {
    if (!pointerTilt) return;
    pointerTilt.invalidate = invalidate;
    return () => { pointerTilt.invalidate = undefined; };
  }, [pointerTilt, invalidate]);
  useEffect(() => { invalidate(); }, [rotation, reduced, extracted, invalidate]);

  useFrame((_, dt) => {
    if (!root.current || !hover.current) return;
    function step(from: number, to: number) {
      if (reduced || Math.abs(from - to) < .001) return to;
      invalidate();
      return MathUtils.damp(from, to, 10, Math.min(.05, Math.max(dt, 1 / 120)));
    }
    root.current.rotation.x = step(root.current.rotation.x, rotation[0]);
    root.current.rotation.y = step(root.current.rotation.y, rotation[1]);
    if (format === "vinyl") {
      const travel = extracted ? .69 : 0;
      media.position.x = step(media.position.x, travel);
      root.current.position.x = step(root.current.position.x, -travel * .5 * Math.cos(rotation[1]));
      const perspective = camera as PerspectiveCamera;
      const zoom = (extracted ? .96 : 1.15) * Math.min(1, size.width / Math.max(1, size.height));
      perspective.zoom = step(perspective.zoom, zoom);
      perspective.updateProjectionMatrix();
    } else {
      media.position.x = step(media.position.x, .513 + (extracted ? .30 : 0));
      media.position.y = step(media.position.y, -.17 + (extracted ? .24 : 0));
      media.position.z = step(media.position.z, .145 + (extracted ? .24 : 0));
      media.rotation.x = step(media.rotation.x, extracted ? -.17 : 0);
      media.rotation.y = step(media.rotation.y, extracted ? -.25 : 0);
      media.rotation.z = step(media.rotation.z, extracted ? -.12 : 0);
    }
    hover.current.rotation.x = step(hover.current.rotation.x, reduced ? 0 : (pointerTilt?.y ?? 0) * maxTilt);
    hover.current.rotation.y = step(hover.current.rotation.y, reduced ? 0 : (pointerTilt?.x ?? 0) * maxTilt);
  });

  return <group ref={hover}><group ref={root} rotation={[FRONT_ANGLE[0], FRONT_ANGLE[1], 0]}
    onPointerDown={event => { event.stopPropagation(); onMediaHit(event.pointerId); }}>
    <primitive object={object} dispose={null} />
    {frontTexture && !(frontTexture instanceof CanvasTexture) &&
      <PackageArtwork texture={frontTexture} size={model.size} x={model.x} z={model.front} />}
    {backTexture && !(backTexture instanceof CanvasTexture) &&
      <PackageArtwork texture={backTexture} size={model.size} x={model.x} z={model.back} back />}
  </group></group>;
}

export default function AlternateRecordScene(props: Props) {
  return <Canvas frameloop="demand" dpr={[1, 1.5]} fallback={props.fallback}
    camera={{ position: [0, 0, 5.7], fov: 34, near: .1, far: 20 }}
    gl={{ alpha: true, antialias: true }} onCreated={({ gl }) => gl.setClearAlpha(0)}>
    <StudioLighting />
    <ambientLight intensity={.24} />
    <directionalLight position={[3, 5, 5]} intensity={1.2} />
    <directionalLight position={[-3, 2, -4]} intensity={.85} />
    <Packaging {...props} />
  </Canvas>;
}
