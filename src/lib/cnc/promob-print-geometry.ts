import type { Promob3DPart } from "./promob-3d";
import type { PreviewVector as Vector } from "./promob-preview-features";
import type { PrintDimension, PrintPoint, PrintView } from "./promob-print";

const BOX_FACES = [
  [0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3],
] as const;
const subtract = (a: Vector, b: Vector): Vector => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = ([x, y, z]: Vector, [a, b, c]: Vector): Vector => [y * c - z * b, z * a - x * c, x * b - y * a];
const unit = (v: Vector): Vector => {
  const n = Math.hypot(...v);
  return n > 0 ? [v[0] / n, v[1] / n, v[2] / n] : [0, 0, 0];
};

export function printProjector({ camera, box }: PrintView) {
  const forward = unit(subtract(camera.target, camera.eye));
  const right = unit(cross(forward, camera.up));
  const up = cross(right, forward);
  const scale = box.height / (camera.top - camera.bottom);
  const focal = box.height / (2 * Math.tan(camera.fov * Math.PI / 360));
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  return (point: Vector): [number, number, number] => {
    const depth = dot(subtract(point, camera.eye), forward);
    const relative = subtract(point, camera.target);
    if (camera.perspective) {
      if (depth <= 0) return [NaN, NaN, depth];
      return [cx + focal * dot(relative, right) / depth, cy - focal * dot(relative, up) / depth, depth];
    }
    return [
      cx + (dot(relative, right) - (camera.left + camera.right) / 2) * scale,
      cy - (dot(relative, up) - (camera.bottom + camera.top) / 2) * scale,
      depth,
    ];
  };
}

type Ring = Vector[];
type Face = { outer: Ring; holes?: Ring[] };

function prismFaces(bottom: Ring, top: Ring, holes: { bottom: Ring; top: Ring }[] = []): Face[] {
  const sides: Face[] = [];
  for (const ring of [{ bottom, top }, ...holes]) {
    for (let i = 0; i < ring.bottom.length; i++) {
      const next = (i + 1) % ring.bottom.length;
      sides.push({ outer: [ring.bottom[i]!, ring.bottom[next]!, ring.top[next]!, ring.top[i]!] });
    }
  }
  return [
    ...sides, { outer: bottom, holes: holes.map((ring) => ring.bottom) },
    { outer: top, holes: holes.map((ring) => ring.top) },
  ];
}

function partFaces(part: Promob3DPart): Face[] {
  if (part.prism) {
    const { outline, z0, z1 } = part.prism;
    return prismFaces(outline.map(([x, y]) => [x, y, z0]), outline.map(([x, y]) => [x, y, z1]));
  }
  if (part.shape) return prismFaces(part.shape.bottom, part.shape.top, part.shape.holes);
  return BOX_FACES.map((indices) => ({ outer: indices.map((index) => part.vertices[index]!) }));
}

const path = (ring: [number, number, number][]) => ring.map(([x, y], index) =>
  `${index === 0 ? "M" : "L"}${x.toFixed(3)} ${y.toFixed(3)}`).join("") + "Z";
const light = unit([0.3, -0.5, 1]);

export function projectPrintFaces(parts: readonly Promob3DPart[], project: ReturnType<typeof printProjector>) {
  return parts.flatMap((part) => partFaces(part).flatMap(({ outer, holes }) => {
    const polygon = outer.map(project);
    if (polygon.some((point) => !point.every(Number.isFinite))) return [];
    const winding = polygon.reduce((area, [x, y], i) => {
      const [nx, ny] = polygon[(i + 1) % polygon.length]!;
      return area + x * ny - y * nx;
    }, 0);
    if (Math.abs(winding) < 1e-6 || (!part.shape && !part.prism && winding > 0)) return [];
    const normal = unit(cross(subtract(outer[1]!, outer[0]!), subtract(outer[2]!, outer[0]!)));
    const shade = 0.86 + 0.14 * Math.abs(dot(normal, light));
    const rgb = part.kind === "parede" ? [247, 247, 245] : part.color;
    const interior = (holes ?? []).map((hole) => hole.map(project)).filter((hole) => hole.every((p) => p.every(Number.isFinite)));
    return [{
      depth: polygon.reduce((sum, point) => sum + point[2], 0) / polygon.length,
      path: path(polygon) + interior.map(path).join(""),
      fill: `rgb(${rgb.map((value) => Math.round(value * shade)).join(",")})`,
    }];
  })).sort((a, b) => b.depth - a.depth);
}

export function printDimensionPlacement(dimension: PrintDimension) {
  const angle = dimension.angle * Math.PI / 180;
  const dx = dimension.offset * Math.cos(angle);
  const dy = dimension.offset * Math.sin(angle);
  const start: PrintPoint = [dimension.start[0] + dx, dimension.start[1] + dy];
  const end: PrintPoint = [dimension.end[0] + dx, dimension.end[1] + dy];
  const middle: PrintPoint = [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2];
  const labelAngle = dimension.textAngle ?? Math.atan2(end[1] - start[1], end[0] - start[0]) * 180 / Math.PI;
  const readableAngle = ((labelAngle + 90) % 180 + 180) % 180 - 90;
  return { start, end, middle, readableAngle };
}

export const PRINT_VIEW_NAMES = {
  iso: "Perspectiva",
  front: "Elevação X/Z",
  side: "Elevação Y/Z",
  plan: "Planta X/Y",
} as const;

export type GeneratedPrintView = keyof typeof PRINT_VIEW_NAMES;

const GENERATED_DIRECTION: Record<GeneratedPrintView, Vector> = {
  iso: [1, -1.6, 1],
  front: [0, -1, 0],
  side: [1, 0, 0],
  plan: [0, 0, 1],
};

/** Uses physical extents in the chosen orthographic view. Saved dimensions use their authored points instead. */
export function generatedPrintLayout(parts: readonly Promob3DPart[], kind: GeneratedPrintView) {
  const min: Vector = [Infinity, Infinity, Infinity];
  const max: Vector = [-Infinity, -Infinity, -Infinity];
  const vertices = parts.flatMap((part) => part.shape ? [...part.shape.top, ...part.shape.bottom] : part.vertices);
  for (const point of vertices) for (const axis of [0, 1, 2] as const) {
    min[axis] = Math.min(min[axis], point[axis]);
    max[axis] = Math.max(max[axis], point[axis]);
  }
  const target: Vector = min.map((value, axis) => (value + max[axis]!) / 2) as Vector;
  const distance = Math.max(1, Math.hypot(...subtract(max, min)));
  const eye = target.map((value, axis) => value + distance * GENERATED_DIRECTION[kind][axis]!) as Vector;
  const up: Vector = kind === "plan" ? [0, 1, 0] : [0, 0, 1];
  const viewport = { x: 10, y: 10, width: 277, height: 156 };
  const view: PrintView = {
    box: viewport,
    camera: { target, eye, up, left: -1, right: 1, bottom: -1, top: 1, perspective: false, fov: 45 },
    hidden: new Set(), hiddenLayers: new Set(),
  };
  const camera = view.camera;
  const projection = printProjector(view);
  function projectedBounds(project: typeof projection) {
    const bounds = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
    for (const vertex of vertices) {
      const [x, y] = project(vertex);
      bounds.left = Math.min(bounds.left, x);
      bounds.right = Math.max(bounds.right, x);
      bounds.top = Math.min(bounds.top, y);
      bounds.bottom = Math.max(bounds.bottom, y);
    }
    return bounds;
  }
  const box = projectedBounds(projection);
  const fit = Math.max(0.1, (box.right - box.left) / 220, (box.bottom - box.top) / 116);
  const cx = (box.left + box.right - 2 * viewport.x - viewport.width) / viewport.height;
  const cy = (2 * viewport.y + viewport.height - box.top - box.bottom) / viewport.height;
  camera.left = cx - fit * viewport.width / viewport.height;
  camera.right = cx + fit * viewport.width / viewport.height;
  camera.bottom = cy - fit;
  camera.top = cy + fit;

  const dimensions: PrintDimension[] = [];
  if (kind !== "iso") {
    const fitted = projectedBounds(printProjector(view));
    const horizontal = kind === "side" ? max[1] - min[1] : max[0] - min[0];
    const vertical = kind === "plan" ? max[1] - min[1] : max[2] - min[2];
    const number = new Intl.NumberFormat("pt-BR", { useGrouping: false, maximumFractionDigits: 2 });
    dimensions.push({
      start: [fitted.left, fitted.top], end: [fitted.right, fitted.top],
      label: number.format(horizontal), angle: -90, textAngle: 0, offset: 8, tick: 1.2, extensions: true,
    }, {
      start: [fitted.right, fitted.bottom], end: [fitted.right, fitted.top],
      label: number.format(vertical), angle: 0, textAngle: -90, offset: 8, tick: 1.2, extensions: true,
    });
  }
  return { views: [view], dimensions };
}
