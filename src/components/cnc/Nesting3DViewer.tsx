import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { NestedSheet, Piece, ProjectSettings } from "@/lib/cnc/types";
import { buildNestingPieceGeometry } from "@/lib/cnc/nesting-3d-geometry";
import { buildNestingVisualOutlines } from "@/lib/cnc/nesting-3d-outlines";
import { fetchNestingTextures, materialKey } from "@/lib/cnc/material-textures";
import { applyCalibration, hexRgb, sanitizeCalibrations, NEUTRAL_CALIBRATION } from "@/lib/cnc/scene-appearance";
import { sheetName } from "@/lib/cnc/sheet-naming";
import mdfCoreAsset from "@/assets/cru_mdf.jpg.asset.json";
import { MDF_CORE_COLOR } from "@/lib/cnc/visual-palette";
import { nestingTextureRotation } from "@/lib/cnc/nesting-texture";
import { resolveMaterialTexture } from "@/lib/cnc/material-texture-matcher";
import { NestingViewCube } from "./NestingViewCube";
import { orbitViewCubeOffset, safeViewCubeDirection, type CubeDirection } from "./nesting-view-cube";

export type View3DStyle = "textured" | "solid" | "wire";

interface Props {
  sheets: NestedSheet[];
  activeIndex: number;
  showAll: boolean;
  pieces: Piece[];
  settings: ProjectSettings;
  selected: string | null;
  onSelect: (id: string | null) => void;
  style: View3DStyle;
  ortho: boolean;
  viewKey: { key: number; view: "iso" | "top" | "front" | "left" };
}

const SHEET_SPACING = 300;

function disposeGroup(group: THREE.Group, retained: Set<THREE.Texture>) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const maps = new Set<THREE.Texture>();
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh || o instanceof THREE.LineSegments)) return;
    geometries.add(o.geometry);
    for (const mat of Array.isArray(o.material) ? o.material : [o.material]) {
      materials.add(mat);
      if ("map" in mat && mat.map instanceof THREE.Texture && !retained.has(mat.map)) maps.add(mat.map);
    }
  });
  geometries.forEach((g) => g.dispose());
  materials.forEach((m) => m.dispose());
  maps.forEach((t) => t.dispose());
  group.clear();
}

function color(i: number) {
  return new THREE.Color().setHSL(((i * 137.508) % 360) / 360, 0.5, 0.58);
}

/** Visualização apenas: geometria física do nesting extrudada; não altera DXF/.TAP. */
export function Nesting3DViewer(p: Props) {
  const host = useRef<HTMLDivElement>(null);
  const ctx = useRef<{
    renderer: THREE.WebGLRenderer; scene: THREE.Scene; persp: THREE.PerspectiveCamera; orthoCam: THREE.OrthographicCamera;
    controls: OrbitControls; group: THREE.Group; box: THREE.Box3; render: () => void;
  } | null>(null);
  const [textures, setTextures] = useState<Map<string, THREE.Texture>>(new Map());
  const [coreTexture, setCoreTexture] = useState<THREE.Texture | null>(null);
  const [cubeOrientation, setCubeOrientation] = useState(() => {
    const camera = new THREE.PerspectiveCamera();
    camera.up.set(0, 0, 1);
    camera.position.set(-0.6, -1, 0.9);
    camera.lookAt(0, 0, 0);
    return camera.quaternion.clone();
  });
  const cubeAnimation = useRef<number | null>(null);

  const cancelCubeAnimation = () => {
    if (cubeAnimation.current !== null) {
      cancelAnimationFrame(cubeAnimation.current);
      cubeAnimation.current = null;
    }
  };

  /** Orbit the existing active camera, keeping the current target and zoom distance. */
  const navigateCube = (direction: CubeDirection) => {
    const c = ctx.current;
    if (!c) return;
    cancelCubeAnimation();
    const cam = c.controls.object as THREE.PerspectiveCamera | THREE.OrthographicCamera;
    const target = c.controls.target.clone();
    const offset = cam.position.clone().sub(target);
    const radius = Math.max(1, offset.length());
    const start = offset.normalize();
    const end = safeViewCubeDirection(direction);
    const rotation = new THREE.Quaternion().setFromUnitVectors(start, end);
    const identity = new THREE.Quaternion();
    const stepRotation = new THREE.Quaternion();
    const started = performance.now();
    const duration = 380;
    const step = (now: number) => {
      const t = Math.min(1, (now - started) / duration);
      const smooth = t * t * (3 - 2 * t);
      stepRotation.slerpQuaternions(identity, rotation, smooth);
      cam.position.copy(target).add(start.clone().applyQuaternion(stepRotation).multiplyScalar(radius));
      cam.lookAt(target);
      c.controls.update();
      c.render();
      setCubeOrientation(cam.quaternion.clone());
      if (t < 1) cubeAnimation.current = requestAnimationFrame(step);
      else cubeAnimation.current = null;
    };
    cubeAnimation.current = requestAnimationFrame(step);
  };
  /** Arrastar o cubo orbita a câmera ativa sem alterar o alvo nem o zoom. */
  const rotateCube = (dx: number, dy: number) => {
    const c = ctx.current;
    if (!c) return;
    cancelCubeAnimation();
    const cam = c.controls.object as THREE.PerspectiveCamera | THREE.OrthographicCamera;
    const target = c.controls.target.clone();
    const offset = cam.position.clone().sub(target);
    cam.position.copy(target).add(orbitViewCubeOffset(offset, dx, dy));
    cam.lookAt(target);
    c.controls.update();
    c.render();
    setCubeOrientation(cam.quaternion.clone());
  };

  const retainedTextures = useRef(new Set<THREE.Texture>());
  retainedTextures.current = new Set([...textures.values(), ...(coreTexture ? [coreTexture] : [])]);
  const propsRef = useRef(p);
  propsRef.current = p;

  useEffect(() => {
    let alive = true;
    const texture = new THREE.TextureLoader().load(mdfCoreAsset.url, (loaded) => {
      if (!alive) { loaded.dispose(); return; }
      loaded.colorSpace = THREE.SRGBColorSpace;
      loaded.wrapS = loaded.wrapT = THREE.RepeatWrapping;
      setCoreTexture(loaded);
    }, undefined, () => {
      texture.dispose();
      if (alive) setCoreTexture(null);
    });
    return () => { alive = false; texture.dispose(); };
  }, []);

  const [texVersion, setTexVersion] = useState(0);
  // Mesmo catálogo/cache do 2D e da tela Texturas: atualiza ao cadastrar ou importar.
  const { data: catalog = [] } = useQuery({ queryKey: ["nesting-textures"], queryFn: fetchNestingTextures, staleTime: 45 * 60 * 1000, refetchInterval: 45 * 60 * 1000 });
  const catalogForMaterial = useMemo(() => {
    const cache = new Map<string, (typeof catalog)[number] | null>();
    return (material: string) => {
      if (!cache.has(material)) cache.set(material, resolveMaterialTexture(material, catalog).texture);
      return cache.get(material) ?? null;
    };
  }, [catalog]);
  useEffect(() => {
    const map = new Map<string, THREE.Texture>();
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin("anonymous");
    for (const r of catalog) {
      if (!r.url) continue;
      const t = loader.load(r.url, () => setTexVersion((v) => v + 1));
      t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      map.set(r.id, t);
    }
    setTextures(map);
    return () => { map.forEach((t) => t.dispose()); };
  }, [catalog]);
  const calibrations = useMemo(() => sanitizeCalibrations(p.settings.textureCalibrations), [p.settings.textureCalibrations]);

  // cena base
  useEffect(() => {
    const el = host.current; if (!el) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#1b1f24");
    scene.add(new THREE.HemisphereLight("#ffffff", "#444455", 1.6));
    const sun = new THREE.DirectionalLight("#ffffff", 1.8);
    sun.position.set(-2000, -3000, 5000);
    scene.add(sun);
    const persp = new THREE.PerspectiveCamera(40, 1, 10, 200000);
    const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, -100000, 100000);
    persp.up.set(0, 0, 1); orthoCam.up.set(0, 0, 1);
    const controls = new OrbitControls(persp, renderer.domElement);
    controls.enableDamping = false;
    const group = new THREE.Group();
    scene.add(group);
    const c = {
      renderer, scene, persp, orthoCam, controls, group, box: new THREE.Box3(),
      render: () => renderer.render(scene, propsRef.current.ortho ? orthoCam : persp),
    };
    ctx.current = c;
    const resize = () => {
      const w = el.clientWidth || 1, h = el.clientHeight || 1;
      renderer.setSize(w, h);
      persp.aspect = w / h; persp.updateProjectionMatrix();
      const half = (orthoCam.top - orthoCam.bottom) / 2 || 2000;
      orthoCam.left = -half * w / h; orthoCam.right = half * w / h; orthoCam.updateProjectionMatrix();
      c.render();
    };
    const ro = new ResizeObserver(resize); ro.observe(el); resize();
    const syncOrientation = () => {
      c.render();
      setCubeOrientation(controls.object.quaternion.clone());
    };
    controls.addEventListener("change", syncOrientation);
    // Manual orbit/pan or wheel input takes priority over a cube animation.
    const stopAnimation = () => cancelCubeAnimation();
    renderer.domElement.addEventListener("pointerdown", stopAnimation);
    renderer.domElement.addEventListener("wheel", stopAnimation);
    // seleção por clique (sem arrasto)
    let down: [number, number] | null = null;
    const onDown = (e: PointerEvent) => { down = [e.clientX, e.clientY]; };
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
      const r = renderer.domElement.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), propsRef.current.ortho ? orthoCam : persp);
      const hit = ray.intersectObjects(group.children, true).find((h) => h.object.userData["instanceId"]);
      propsRef.current.onSelect(hit ? hit.object.userData["instanceId"] : null);
    };
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);
    return () => {
      cancelCubeAnimation();
      ro.disconnect();
      controls.removeEventListener("change", syncOrientation);
      renderer.domElement.removeEventListener("pointerdown", stopAnimation);
      renderer.domElement.removeEventListener("wheel", stopAnimation);
      controls.dispose(); disposeGroup(group, retainedTextures.current); renderer.dispose(); el.removeChild(renderer.domElement); ctx.current = null;
    };
  }, []);

  // geometria
  useEffect(() => {
    const c = ctx.current; if (!c) return;
    disposeGroup(c.group, retainedTextures.current);
    const byId = new Map(p.pieces.map((x) => [x.id, x]));
    const list = p.showAll ? p.sheets : p.sheets.filter((_, i) => i === p.activeIndex);
    let ox = 0;
    const useCoreTexture = p.style === "textured" && coreTexture !== null;
    const cutMat = new THREE.MeshStandardMaterial({
      // White multiplier preserves the uploaded photograph's colors.
      color: useCoreTexture ? new THREE.Color(1, 1, 1) : MDF_CORE_COLOR,
      map: useCoreTexture ? coreTexture : null, roughness: 1, metalness: 0,
      wireframe: p.style === "wire",
    });
    const edgeMat = new THREE.LineBasicMaterial({ color: p.style === "wire" ? "#9fe0b0" : "#202020" });
    const selMat = new THREE.LineBasicMaterial({ color: "#3b82f6" });
    list.forEach((sheet) => {
      const sg = new THREE.Group(); sg.position.x = ox; c.group.add(sg);
      const t = sheet.thickness;
      // mesa/sobra da chapa
      const base = new THREE.Mesh(new THREE.BoxGeometry(sheet.width, sheet.height, 2),
        new THREE.MeshStandardMaterial({ color: "#5c6168", roughness: 0.9, wireframe: p.style === "wire" }));
      base.position.set(sheet.width / 2, sheet.height / 2, -1); sg.add(base);
      // rótulo
      const cv = document.createElement("canvas"); cv.width = 1024; cv.height = 128;
      const g = cv.getContext("2d");
      if (g) { g.fillStyle = "#f2f2f2"; g.font = "bold 64px sans-serif"; g.fillText(sheetName(sheet), 10, 88); }
      const lbl = new THREE.Mesh(new THREE.PlaneGeometry(1600, 200), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true }));
      lbl.position.set(800, sheet.height + 160, 0); sg.add(lbl);
      const key = materialKey(sheet.material ?? "");
      const row = catalogForMaterial(sheet.material ?? "");
      const tex = row ? textures.get(row.id) : undefined;
      const cal = calibrations[key] ?? NEUTRAL_CALIBRATION;
      // Mesma calibração do Ambiente 3D: cor do catálogo calibrada; textura multiplicada pelo tom calibrado.
      const baseRgb = (row && hexRgb(row.color_hex)) ?? [216, 199, 168] as [number, number, number];
      const solid = applyCalibration(baseRgb, cal);
      const mul = applyCalibration([255, 255, 255], { ...cal, contrast: 1 });
      const toColor = (v: [number, number, number]) => new THREE.Color(`rgb(${v[0]},${v[1]},${v[2]})`);
      const grainRot = nestingTextureRotation(row?.grain_direction, cal.rotation);
      sheet.items.forEach((item, idx) => {
        const piece = byId.get(item.pieceId); if (!piece) return;
        const thickness = t ?? piece.thickness;
        if (thickness === null || !Number.isFinite(thickness) || thickness <= 0) return;
        const geo = buildNestingPieceGeometry(piece, item, p.settings, thickness);
        let mat: THREE.Material;
        if (p.style === "textured" && tex && cal.textureMix > 0) {
          const tt = tex.clone(); tt.needsUpdate = true;
          // veio em Y; escala ~1 m ajustada pela calibração
          tt.repeat.set(1 / (1000 * cal.scale), 1 / (1000 * cal.scale));
          // UVs are already in physical sheet coordinates, including piece rotation.
          tt.rotation = grainRot;
          mat = new THREE.MeshStandardMaterial({ map: tt, color: toColor(mul).lerp(toColor(solid), 1 - cal.textureMix), roughness: 0.7 });
        } else mat = new THREE.MeshStandardMaterial({ color: p.style === "textured" ? toColor(solid) : color(idx), roughness: 0.7, wireframe: p.style === "wire" });
        const mesh = new THREE.Mesh(geo, [mat, cutMat]);
        mesh.userData["instanceId"] = item.instanceId; sg.add(mesh);
        const isSel = item.instanceId === p.selected;
        // Contornos da forma física: não revelar diagonais de triangulação entre furos.
        const outlines = buildNestingVisualOutlines(geo);
        sg.add(new THREE.LineSegments(outlines, isSel ? selMat : edgeMat));
        if (isSel) { const hl = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: "#3b82f6", transparent: true, opacity: 0.35 })); hl.userData["instanceId"] = item.instanceId; sg.add(hl); }
      });
      ox += sheet.width + SHEET_SPACING;
    });
    c.box.setFromObject(c.group);
    c.render();
  }, [p.sheets, p.activeIndex, p.showAll, p.pieces, p.settings, p.selected, p.style, textures, coreTexture, catalogForMaterial, calibrations, texVersion]);

  // câmera: projeção e vistas
  const fitKey = `${p.showAll}|${p.activeIndex}|${p.sheets.length}`;
  useEffect(() => {
    const c = ctx.current; if (!c || c.box.isEmpty()) return;
    cancelCubeAnimation();
    const center = c.box.getCenter(new THREE.Vector3()), size = c.box.getSize(new THREE.Vector3());
    const r = Math.max(size.x, size.y, 500);
    const dir = { iso: [-0.6, -1, 0.9], top: [0, -0.0001, 1], front: [0, -1, 0.0001], left: [-1, 0, 0.0001] }[p.viewKey.view];
    const v = new THREE.Vector3(...(dir as [number, number, number])).normalize().multiplyScalar(r * 1.4);
    const cam = p.ortho ? c.orthoCam : c.persp;
    cam.position.copy(center).add(v);
    const el = c.renderer.domElement, asp = el.clientWidth / Math.max(1, el.clientHeight);
    c.orthoCam.top = r * 0.6; c.orthoCam.bottom = -r * 0.6; c.orthoCam.left = -r * 0.6 * asp; c.orthoCam.right = r * 0.6 * asp;
    c.orthoCam.zoom = 1; c.orthoCam.updateProjectionMatrix();
    c.controls.object = cam;
    c.controls.target.copy(center); c.controls.update(); c.render();
  }, [p.viewKey.key, p.viewKey.view, p.ortho, fitKey]);

  return (
    <div className="technical-viewer relative min-h-[420px] w-full flex-1 overflow-hidden">
      <div ref={host} className="absolute inset-0" />
      <NestingViewCube orientation={cubeOrientation} onNavigate={navigateCube} onRotate={rotateCube} />
    </div>
  );
}
