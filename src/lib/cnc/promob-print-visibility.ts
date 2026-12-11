import * as Clipper from "clipper-lib";

type Point = [number, number];
type Projected = [number, number, number];

export type PrintPolygon = { outer: Projected[]; holes: Projected[][]; opacity?: number };
const SCALE = 10000;
// Depth is measured in model millimetres. A tolerance avoids seams at coincident joints.
const DEPTH_EPSILON = 0.002;
const signedArea = (ring: readonly Point[]) => ring.reduce((sum, [x, y], i) => {
  const [nx, ny] = ring[(i + 1) % ring.length]!;
  return sum + x * ny - y * nx;
}, 0);

export function projectedArea(ring: Projected[]) {
  const origin = ring[0]!;
  return signedArea(ring.map(([x, y]) => [x - origin[0], y - origin[1]]));
}

function depthPlane(ring: Projected[]) {
  const [x0, y0, z0] = ring[0]!;
  const [x1, y1, z1] = ring[1]!;
  const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
  for (const [x, y, z] of ring.slice(2)) {
    const determinant = dx * (y - y0) - dy * (x - x0);
    if (Math.abs(determinant) <= 1e-8) continue;
    const a = (dz * (y - y0) - dy * (z - z0)) / determinant;
    const b = (dx * (z - z0) - dz * (x - x0)) / determinant;
    return ([u, v]: Point) => z0 + a * (u - x0) + b * (v - y0);
  }
  return () => z0;
}

function pathOf(ring: Projected[], hole: boolean) {
  const points = ring.map(([x, y]) => ({ X: Math.round(x * SCALE), Y: Math.round(y * SCALE) }));
  if (Clipper.Clipper.Orientation(points) === hole) points.reverse();
  return points;
}

function clip(subject: { X: number; Y: number }[][], mask: { X: number; Y: number }[][], operation: number) {
  const clipper = new Clipper.Clipper();
  clipper.AddPaths(subject, Clipper.PolyType.ptSubject, true);
  clipper.AddPaths(mask, Clipper.PolyType.ptClip, true);
  const output: { X: number; Y: number }[][] = [];
  clipper.Execute(operation, output, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
  return output;
}

function nearSide(corners: Point[], distance: (point: Point) => number): Point[] {
  const polygon: Point[] = [];
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i]!, b = corners[(i + 1) % corners.length]!;
    const da = distance(a), db = distance(b);
    if (da >= 0) polygon.push(a);
    if ((da < 0) !== (db < 0)) {
      const t = da / (da - db);
      polygon.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
    }
  }
  return polygon;
}

/** Returns each visible region in paper coordinates. Nearer faces mask only their actual projected footprint. */
export function visiblePrintRegions(faces: PrintPolygon[]): (Point[][] | undefined)[] {
  const indexed = faces.map((face, index) => ({
    index,
    opacity: face.opacity,
    left: Math.min(...face.outer.map(([x]) => x)),
    right: Math.max(...face.outer.map(([x]) => x)),
    top: Math.min(...face.outer.map(([, y]) => y)),
    bottom: Math.max(...face.outer.map(([, y]) => y)),
    paths: [pathOf(face.outer, false), ...face.holes.map((ring) => pathOf(ring, true))],
    depth: depthPlane(face.outer),
    masks: [] as { X: number; Y: number }[][],
  })).sort((a, b) => a.left - b.left);

  function addMask(target: typeof indexed[number], other: typeof indexed[number]) {
    if (other.opacity !== undefined && other.opacity < 1) return;
    const left = Math.max(target.left, other.left), right = Math.min(target.right, other.right);
    const top = Math.max(target.top, other.top), bottom = Math.min(target.bottom, other.bottom);
    if (right - left < 1 / SCALE || bottom - top < 1 / SCALE) return;
    const corners: Point[] = [[left, top], [right, top], [right, bottom], [left, bottom]];
    // Retain one owner at coplanar overlaps to prevent double drawing and z-fighting.
    const bias = other.index < target.index ? DEPTH_EPSILON : -DEPTH_EPSILON;
    const distance = (point: Point) => target.depth(point) - other.depth(point) + bias;
    const signs = corners.map(distance);
    if (signs.every((value) => value <= 0)) return;
    if (signs.every((value) => value >= 0)) {
      target.masks.push(...other.paths);
      return;
    }
    const half = nearSide(corners, distance);
    if (half.length >= 3) {
      target.masks.push(...clip(other.paths, [pathOf(half.map(([x, y]) => [x, y, 0]), false)], Clipper.ClipType.ctIntersection));
    }
  }

  for (let i = 0; i < indexed.length; i++) {
    const a = indexed[i]!;
    for (let j = i + 1; j < indexed.length && indexed[j]!.left < a.right; j++) {
      const b = indexed[j]!;
      addMask(a, b);
      addMask(b, a);
    }
  }
  const visible: (Point[][] | undefined)[] = Array(faces.length).fill(undefined);
  for (const face of indexed) {
    if (face.masks.length) {
      visible[face.index] = clip(face.paths, face.masks, Clipper.ClipType.ctDifference)
        .map((ring) => ring.map(({ X, Y }) => [X / SCALE, Y / SCALE]));
    }
  }
  return visible;
}
