import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { wallSolids, type FurnitureReference, type Wall } from "@/lib/cnc/parametric-walls";

function disposeVolumes(group: THREE.Group) {
  const materials = new Set<THREE.Material>();
  for (const object of group.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]) {
    object.geometry.dispose();
    materials.add(object.material);
  }
  materials.forEach((material) => material.dispose());
  group.clear();
}

type World = {
  group: THREE.Group;
  render: () => void;
  fit: () => void;
  focused: boolean;
};

export function ParametricWallPreview({ walls, furniture, selected, fitRequest }: {
  walls: Wall[];
  furniture: readonly FurnitureReference[];
  selected: string | null;
  fitRequest: number;
}) {
  const host = useRef<HTMLDivElement>(null);
  const world = useRef<World | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true }); }
    catch { setError(true); return; }

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xe7edf3);
    const camera = new THREE.PerspectiveCamera(45, 1, 1, 1000000);
    const group = new THREE.Group();
    scene.add(group, new THREE.HemisphereLight(0xffffff, 0x687587, 2));
    const light = new THREE.DirectionalLight(0xffffff, 2);
    light.position.set(3000, 6000, 4000);
    scene.add(light);

    const grid = new THREE.GridHelper(10000, 20);
    scene.add(grid);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    element.appendChild(renderer.domElement);
    const controls = new OrbitControls(camera, renderer.domElement);
    const render = () => renderer.render(scene, camera);
    const fit = () => {
      const bounds = new THREE.Box3().setFromObject(group);
      const center = new THREE.Vector3();
      const size = bounds.isEmpty() ? 5000 : Math.max(2000, bounds.getSize(new THREE.Vector3()).length());
      if (!bounds.isEmpty()) bounds.getCenter(center);
      camera.position.copy(center).add(new THREE.Vector3(size, size * .8, size));
      controls.target.copy(center);
      grid.position.set(center.x, 0, center.z);
      grid.scale.setScalar(size / 5000);
      controls.update();
      render();
    };
    world.current = { group, render, fit, focused: false };
    const resize = () => {
      camera.aspect = Math.max(1, element.clientWidth) / Math.max(1, element.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(element.clientWidth, element.clientHeight);
      render();
    };
    const observer = new ResizeObserver(resize);
    controls.addEventListener("change", render);
    observer.observe(element);
    fit();
    resize();
    return () => {
      world.current = null;
      observer.disconnect();
      controls.dispose();
      disposeVolumes(group);
      grid.geometry.dispose();
      (grid.material as THREE.Material).dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  useEffect(() => {
    const view = world.current;
    if (!view) return;
    disposeVolumes(view.group);
    for (const wall of walls) {
      for (const solid of wallSolids(wall)) {
        const shape = new THREE.Shape(solid.outline.map(({ x, y }) => new THREE.Vector2(x, y)));
        const geometry = new THREE.ExtrudeGeometry(shape, { depth: solid.height, bevelEnabled: false });
        geometry.rotateX(-Math.PI / 2);
        const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0xd4d6d8 }));
        mesh.userData["wallId"] = wall.id;
        mesh.position.y = solid.elevation;
        view.group.add(mesh);
      }
    }
    for (const ref of furniture) {
      const [x0, y0, z0] = ref.min, [x1, y1, z1] = ref.max;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, z1 - z0, y1 - y0),
        new THREE.MeshStandardMaterial({ color: 0x668295, transparent: true, opacity: .32, depthWrite: false }));
      mesh.position.set((x0 + x1) / 2, (z0 + z1) / 2, -(y0 + y1) / 2);
      view.group.add(mesh);
    }
    if (!view.focused && view.group.children.length) { view.focused = true; view.fit(); }
    else view.render();
  }, [walls, furniture]);

  useEffect(() => {
    const view = world.current;
    if (!view) return;
    for (const object of view.group.children as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[]) {
      const id = object.userData["wallId"];
      if (id) object.material.color.set(id === selected ? 0x5599ee : 0xd4d6d8);
    }
    view.render();
  }, [walls, furniture, selected]);

  useEffect(() => { if (fitRequest) world.current?.fit(); }, [fitRequest]);
  return <div ref={host} className="relative h-[520px] min-w-0 overflow-hidden rounded border">
    {error && <p className="p-4">WebGL indisponível. Use a planta 2D.</p>}
  </div>;
}
