import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { ObjectPart } from '../physicalGesture';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
export type ScanStatus = 'loading' | 'ready' | 'missing' | 'failed';
export type RecordPointerTilt = { x: number; y: number; invalidate?: () => void };
type Props = { opened: boolean; extracted: boolean; bookletOut: boolean; onHit: (part: ObjectPart, pointerId: number) => void; rotation: [number, number]; reduced: boolean; front?: string; back?: string; disc?: string; tray?: string; inside?: string; title: string; onTexture: (slot: string, status: ScanStatus) => void; fallback: React.ReactNode; onFrontFrame?: () => void; pointerTilt?: RecordPointerTilt };
const MAX_POINTER_TILT = THREE.MathUtils.degToRad(7);
export function useScan(url: string | undefined, label: string, slot: string, onTexture: Props['onTexture'], title = '') {
  const [value, setValue] = useState<{ key: string; texture: THREE.Texture }>();
  const key = `${url ?? ''}:${label}:${title}`;
  useEffect(() => {
    let active = true;
    let remote: THREE.Texture | undefined;
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#30333a'; ctx.fillRect(0,0,512,512);
      if (slot === 'front') {
        ctx.strokeStyle = '#707680'; ctx.strokeRect(20,20,472,472);
        ctx.fillStyle = '#f1f3f5'; ctx.textAlign = 'center'; ctx.font = '24px sans-serif'; ctx.fillText(title,256,246,450);
        ctx.font = '14px sans-serif'; ctx.fillText(label,256,280,450);
      }
    }
    const fallback = new THREE.CanvasTexture(canvas); fallback.colorSpace = THREE.SRGBColorSpace;
    setValue({ key, texture: fallback }); onTexture(slot, url ? 'loading' : 'missing');
    if (url) {
      remote = new THREE.TextureLoader().setCrossOrigin('anonymous').load(url, texture => {
        if (!active) { texture.dispose(); return; }
        texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
        setValue({ key, texture }); onTexture(slot, 'ready');
      }, undefined, () => { if (active) onTexture(slot, 'failed'); });
    }
    return () => { active = false; fallback.dispose(); remote?.dispose(); };
  }, [url, label, slot, onTexture, title, key]);
  return value?.key === key ? value.texture : null;
}
export function ScanPlane({ texture, size, at, reverse = false, onAfterRender }: { texture: THREE.Texture | null; size: [number, number]; at: [number, number, number]; reverse?: boolean; onAfterRender?: () => void }) {
  const image = texture?.image as { width?: number; height?: number } | undefined;
  const ratio = image?.width && image?.height ? image.width / image.height : 1;
  return <mesh position={at} rotation={[0, reverse ? Math.PI : 0, 0]} onAfterRender={onAfterRender}><planeGeometry args={[Math.min(size[0], size[1] * ratio),Math.min(size[1],size[0]/ratio)]}/><meshBasicMaterial key={texture?.uuid ?? "untextured"} map={texture} color={texture ? '#ffffff' : '#30333a'} toneMapped={false}/></mesh>;
}
export const MODEL_URL = `${import.meta.env.BASE_URL}models/cd-jewel-case.glb?v=optical-2`;

// The GLB contains the author's original meshes, normalized to face +Z.
// Named nodes are independent and their geometry uses a common scale.
export function useJewelParts() {
  const { scene } = useLoader(GLTFLoader, MODEL_URL);
  return useMemo(() => {
    function part(name: string) {
      const object = scene.getObjectByName(name);
      if (!object) throw new Error(`Jewel case model is missing ${name}`);
      return object.clone(true);
    }
    return { base: part('BackShell'), lid: part('FrontLid'), booklet: part('Booklet'), disc: part('CompactDisc') };
  }, [scene]);
}

function RecordObject(props: Props) {
  const model = useJewelParts();
  const root = useRef<THREE.Group>(null), lid = useRef<THREE.Group>(null), disc = useRef<THREE.Group>(null), booklet = useRef<THREE.Group>(null);
  const hover = useRef<THREE.Group>(null);
  const front = useScan(props.front, 'FRONT SCAN UNAVAILABLE', 'front', props.onTexture, props.title);
  const back = useScan(props.back, 'BACK SCAN UNAVAILABLE', 'back', props.onTexture);
  const inside = useScan(props.inside, 'BOOKLET SCAN UNAVAILABLE', 'inside', props.onTexture);
  const printedDisc = useScan(props.disc, 'GENERIC DISC', 'disc', props.onTexture);
  const tray = useScan(props.tray, 'TRAY SCAN UNAVAILABLE', 'tray', props.onTexture);
  const ready = (texture: THREE.Texture | null) => texture !== null && !(texture instanceof THREE.CanvasTexture);
  const invalidate = useThree(s => s.invalidate);
  const size = useThree(s => s.size);
  const { pointerTilt } = props;
  useEffect(() => {
    if (!pointerTilt) return;
    pointerTilt.invalidate = invalidate;
    invalidate();
    return () => { pointerTilt.invalidate = undefined; };
  }, [pointerTilt, invalidate]);
  useEffect(() => { invalidate(); }, [props.opened, props.extracted, props.bookletOut, props.rotation, props.reduced, front, back, inside, printedDisc, tray, invalidate, size.width, size.height]);
  useFrame(({ camera }, dt) => {
    if (!root.current || !lid.current || !disc.current || !booklet.current) return;
    const angle = props.opened ? -Math.PI * .96 : 0;
    const width = props.bookletOut ? 3.9 : props.extracted ? 4.0 : props.opened ? 3.16 : 1.68;
    const zoom = Math.min(1.82, 3.40 / 1.62, 3.40 * (size.width / Math.max(1,size.height)) / width);
    const d = props.reduced ? 1 : 1 - Math.exp(-Math.max(1/120, Math.min(dt, .05)) * 10);
    let remaining = 0;
    function step(from: number, to: number) {
      const next = THREE.MathUtils.lerp(from, to, d);
      if (Math.abs(to - next) <= .001) return to;
      remaining += Math.abs(to - next);
      return next;
    }
    root.current.rotation.x = step(root.current.rotation.x, props.rotation[0]);
    root.current.rotation.y = step(root.current.rotation.y, props.rotation[1]);
    if (hover.current) {
      // Apply the tilt in camera-facing axes, even when looking at the back of the case.
      hover.current.rotation.x = step(hover.current.rotation.x, props.reduced ? 0 : (pointerTilt?.y ?? 0) * MAX_POINTER_TILT);
      hover.current.rotation.y = step(hover.current.rotation.y, props.reduced ? 0 : (pointerTilt?.x ?? 0) * MAX_POINTER_TILT);
    }
    const center = props.bookletOut ? .96 : props.extracted ? .30 : props.opened ? .70 : 0;
    root.current.position.x = step(root.current.position.x, center * Math.cos(props.rotation[1]));
    lid.current.rotation.y = step(lid.current.rotation.y, angle);
    // Disc seats into the existing moulded tray, centered at X=.065.
    disc.current.position.x = step(disc.current.position.x, props.extracted ? 1.12 : .065);
    disc.current.position.z = step(disc.current.position.z, props.extracted ? .38 : .013);
    disc.current.rotation.y = step(disc.current.rotation.y, props.extracted ? -.24 : 0);
    // Booklet stays in the lid until explicitly lifted.
    booklet.current.position.x = step(booklet.current.position.x, props.bookletOut ? 1.29 : .7771875);
    booklet.current.position.z = step(booklet.current.position.z, props.bookletOut ? -.20 : .025);
    booklet.current.rotation.z = step(booklet.current.rotation.z, props.bookletOut ? -.07 : 0);
    camera.zoom = step(camera.zoom, zoom); camera.updateProjectionMatrix();
    if (remaining > .001) invalidate();
  });
  return <group ref={hover}><group ref={root} rotation={[.17,-.37,0]} onPointerDown={event => { event.stopPropagation(); props.onHit("case", event.pointerId); }}>
    <primitive object={model.base} dispose={null}/>
    {/* Artwork surfaces supplement the original moulded geometry; no sample artwork is embedded. */}
    {ready(back) && <ScanPlane texture={back} size={[1.40,1.27]} at={[0,0,-.034]} reverse/>}
    {ready(tray) && <ScanPlane texture={tray} size={[1.26,1.25]} at={[.065,0,-.019]}/>}
    <group ref={disc} position={[.065,0,.013]} onPointerDown={event => { if (props.opened) { event.stopPropagation(); props.onHit("disc", event.pointerId); } }}>
      <primitive object={model.disc} dispose={null}/>
      {ready(printedDisc) && <mesh position={[0,0,.007]}><ringGeometry args={[.083,.606,128]}/><meshBasicMaterial key={printedDisc?.uuid} map={printedDisc} toneMapped={false}/></mesh>}
    </group>
    {/* Hinge is at the left edge, not the lid's geometric centre. */}
    <group ref={lid} position={[-.715,0,.046]}>
      <primitive object={model.lid} dispose={null}/>
      <group ref={booklet} position={[.7771875,0,.025]} onPointerDown={event => { if (props.opened) { event.stopPropagation(); props.onHit("booklet", event.pointerId); } }}>
        <primitive object={model.booklet} dispose={null}/>
        <ScanPlane texture={front} size={[1.285,1.280]} at={[0,0,.002]} onAfterRender={ready(front) ? props.onFrontFrame : undefined}/>
        {ready(inside) && <ScanPlane texture={inside} size={[1.285,1.280]} at={[0,0,-.002]} reverse/>}
      </group>
    </group>
  </group></group>;
}
export function StudioLighting() {
  const { gl, scene, invalidate } = useThree();
  useEffect(() => {
    const room = new RoomEnvironment();
    const generator = new THREE.PMREMGenerator(gl);
    const previous = scene.environment;
    let target: ReturnType<THREE.PMREMGenerator['fromScene']>;
    try { target = generator.fromScene(room, .04); }
    catch { return; }
    finally { room.dispose(); generator.dispose(); }
    scene.environment = target.texture;
    invalidate();
    return () => {
      if (scene.environment === target.texture) scene.environment = previous;
      target.dispose();
    };
  }, [gl, scene, invalidate]);
  return null;
}
export default function PhysicalRecordScene(props: Props) {
  return <Canvas frameloop="demand" dpr={[1,1.5]} camera={{ position: [0,0,5.6], fov: 34, zoom: 1.2, near: .1, far: 30 }} gl={{ antialias: true, alpha: true }} onCreated={({ gl }) => gl.setClearAlpha(0)} fallback={props.fallback}>
    <StudioLighting/><ambientLight intensity={.16}/><directionalLight position={[3,4,5]} intensity={1.0}/><directionalLight position={[-3,1,3]} intensity={.35} color="#e0e5eb"/>
    <RecordObject {...props}/>
  </Canvas>;
}
