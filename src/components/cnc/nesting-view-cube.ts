import * as THREE from "three";

/** The CNC viewer uses Z up, X to the right and -Y as the front of the sheet. */
export type CubeFaceId = "top" | "bottom" | "front" | "back" | "left" | "right";
type Axis = -1 | 0 | 1;
export type CubeDirection = [number, number, number];
type CubeVertex = [Axis, Axis, Axis];

export const VIEW_CUBE_FACES: ReadonlyArray<{
  id: CubeFaceId; label: string; description: string; direction: CubeDirection;
}> = [
  { id: "top", label: "TOP", description: "Vista superior", direction: [0, 0, 1] },
  { id: "front", label: "FRONT", description: "Vista frontal", direction: [0, -1, 0] },
  { id: "left", label: "LEFT", description: "Vista esquerda", direction: [-1, 0, 0] },
  { id: "right", label: "RIGHT", description: "Vista direita", direction: [1, 0, 0] },
  { id: "back", label: "BACK", description: "Vista traseira", direction: [0, 1, 0] },
  { id: "bottom", label: "BOTTOM", description: "Vista inferior", direction: [0, 0, -1] },
];

const corners: CubeVertex[] = [
  [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
  [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1],
];
const faces: ReadonlyArray<{ id: CubeFaceId; vertices: number[] }> = [
  { id: "top", vertices: [4, 5, 6, 7] },
  { id: "bottom", vertices: [0, 1, 2, 3] },
  { id: "front", vertices: [0, 1, 5, 4] },
  { id: "back", vertices: [3, 2, 6, 7] },
  { id: "left", vertices: [0, 3, 7, 4] },
  { id: "right", vertices: [1, 2, 6, 5] },
];

export interface CubePoint { x: number; y: number; depth: number }
export interface CubeFace {
  id: CubeFaceId; label: string; description: string; direction: CubeDirection;
  points: CubePoint[]; center: CubePoint; depth: number;
}
export interface CubeEdge {
  key: string; a: CubePoint; b: CubePoint; direction: CubeDirection; description: string;
}
export interface CubeCorner {
  key: string; point: CubePoint; direction: CubeDirection; description: string;
}
export interface CubeProjection { faces: CubeFace[]; edges: CubeEdge[]; corners: CubeCorner[] }

const faceLabel = (direction: CubeDirection) => {
  const names: string[] = [];
  if (direction[2] > 0) names.push("superior");
  if (direction[2] < 0) names.push("inferior");
  if (direction[1] < 0) names.push("frontal");
  if (direction[1] > 0) names.push("traseira");
  if (direction[0] < 0) names.push("esquerda");
  if (direction[0] > 0) names.push("direita");
  return `Vista ${names.join(" ")}`;
};

/**
 * Project a miniature cube using the inverse of the actual Three.js camera
 * quaternion. All clicks return WORLD directions, never screen-space vectors.
 * This remains correct after manual OrbitControls orbit, pan or projection changes.
 */
export function projectViewCube(cameraOrientation: THREE.Quaternion): CubeProjection {
  const inv = cameraOrientation.clone().invert();
  const vectors = corners.map(([x, y, z]) => new THREE.Vector3(x, y, z).applyQuaternion(inv));
  const screen = vectors.map((v): CubePoint => ({
    x: 80 + v.x * 37, y: 79 - v.y * 37, depth: v.z,
  }));
  const visibleFaces = faces.flatMap((face): CubeFace[] => {
    const info = VIEW_CUBE_FACES.find((f) => f.id === face.id)!;
    const normal = new THREE.Vector3(...info.direction).applyQuaternion(inv);
    if (normal.z <= 0.015) return [];
    const points = face.vertices.map((i) => screen[i]!);
    const center = {
      x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
      y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
      depth: points.reduce((sum, p) => sum + p.depth, 0) / points.length,
    };
    return [{ ...info, points, center, depth: center.depth }];
  }).sort((a, b) => a.depth - b.depth);

  const edges: CubeEdge[] = [];
  for (let a = 0; a < corners.length; a++) {
    for (let b = a + 1; b < corners.length; b++) {
      const va = corners[a]!, vb = corners[b]!;
      if (va.filter((v, i) => v !== vb[i]).length !== 1) continue;
      // Only expose visible edges: clicking selects the bisector of their two faces.
      const direction: CubeDirection = [
        (va[0] + vb[0]) / 2, (va[1] + vb[1]) / 2, (va[2] + vb[2]) / 2,
      ];
      const forward = new THREE.Vector3(...direction).normalize().applyQuaternion(inv);
      if (forward.z <= 0.08) continue;
      edges.push({ key: `${a}-${b}`, a: screen[a]!, b: screen[b]!,
        direction, description: faceLabel(direction) });
    }
  }
  const projectedCorners: CubeCorner[] = corners.flatMap((direction, index) => {
    const point = screen[index]!;
    if (point.depth <= 0.1) return [];
    return [{ key: `corner-${index}`, point,
      direction: [...direction] as CubeDirection, description: faceLabel(direction) }];
  });
  return { faces: visibleFaces, edges, corners: projectedCorners };
}

/** Avoid camera-up singularity when looking along Z with Z as world up. */
export function safeViewCubeDirection(direction: CubeDirection): THREE.Vector3 {
  const vector = new THREE.Vector3(...direction).normalize();
  if (Math.abs(vector.z) > 0.999999) vector.y = -0.0001;
  return vector.normalize();
}

/**
 * Calcula a rotação livre pelo arrasto do ViewCube no sistema Z-up do Nesting.
 * Move só a órbita da câmera: centro, distância, zoom e peças ficam intactos.
 * A inclinação é limitada perto dos polos para evitar inversões bruscas.
 */
export function orbitViewCubeOffset(offset: THREE.Vector3, deltaX: number, deltaY: number): THREE.Vector3 {
  const radius = offset.length();
  if (radius <= 1e-9 || (!deltaX && !deltaY)) return offset.clone();
  const sensitivity = 0.018;
  const azimuth = Math.atan2(offset.y, offset.x) - deltaX * sensitivity;
  // Invertido a pedido do operador: arrastar para cima aproxima a vista superior.
  const polar = THREE.MathUtils.clamp(
    Math.acos(THREE.MathUtils.clamp(offset.z / radius, -1, 1)) - deltaY * sensitivity,
    0.01, Math.PI - 0.01,
  );
  const horizontal = radius * Math.sin(polar);
  return new THREE.Vector3(
    horizontal * Math.cos(azimuth),
    horizontal * Math.sin(azimuth),
    radius * Math.cos(polar),
  );
}
