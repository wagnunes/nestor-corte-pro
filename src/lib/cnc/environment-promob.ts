import { distance, insertWall, validWall, type EnvironmentConstruction, type FurnitureReference, type Point, type Wall } from "./parametric-walls";
import { orthogonalStrips } from "./nesting-shapes";
import type { Promob3DScene } from "./promob-3d";

const precision = 0.02; // mm; o Promob informa as coordenadas com três casas.
const subtract = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;

function fromPrism(prism: NonNullable<Promob3DScene["parts"][number]["prism"]>, id: string): Wall | null {
  const ring = prism.outline.map(([x, y]) => ({ x, y }));
  const vertices = ring.filter((point, index) => distance(point, ring[(index + ring.length - 1) % ring.length]!) > precision);
  const corners = vertices.filter((point, index) => {
    const before = subtract(point, vertices[(index + vertices.length - 1) % vertices.length]!);
    const after = subtract(vertices[(index + 1) % vertices.length]!, point);
    return Math.abs(cross(before, after)) / Math.max(Math.hypot(before.x, before.y), Math.hypot(after.x, after.y)) > precision;
  });
  if (corners.length !== 4) return null;
  const area = corners.reduce((sum, point, i) => sum + cross(point, corners[(i + 1) % 4]!), 0);
  if (area < 0) corners.reverse();

  // As duas faces paralelas definem a espessura. As pontas podem ser chanfradas.
  const candidates = corners.flatMap((a, index) => {
    const b = corners[(index + 1) % 4]!, farB = corners[(index + 2) % 4]!, farA = corners[(index + 3) % 4]!;
    const length = distance(a, b);
    if (length < 1) return [];
    const direction = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    const nextA = subtract(farA, a), nextB = subtract(farB, b);
    const thickness = cross(direction, nextA);
    if (thickness < 1 || Math.abs(thickness - cross(direction, nextB)) > precision) return [];
    const start = dot(direction, nextA), end = dot(direction, nextB);
    const wall: Wall = {
      id, a, b, height: prism.z1 - prism.z0, thickness, elevation: prism.z0,
      reference: "right", ends: { start, end },
    };
    return validWall(wall) ? [{ wall, span: 2 * length + end - start }] : [];
  });
  return candidates.sort((a, b) => b.span - a.span)[0]?.wall ?? null;
}

/** Divide uma parede contínua em trechos retangulares sem preencher áreas vazias. */
function orthogonalRuns(prism: NonNullable<Promob3DScene["parts"][number]["prism"]>, id: string): Wall[] {
  const points = prism.outline.map(([x, y]) => ({ x, y }));
  if (points.length < 4) return [];
  const edges = points.map((a, i) => ({ a, b: points[(i + 1) % points.length]! }));
  const { a: origin, b } = edges.sort((a, b) => distance(b.a, b.b) - distance(a.a, a.b))[0]!;
  const length = distance(origin, b);
  if (length < 1) return [];
  const axis = { x: (b.x - origin.x) / length, y: (b.y - origin.y) / length };
  const local = points.map((point) => ({ x: dot(axis, subtract(point, origin)), y: cross(axis, subtract(point, origin)) }));
  const snap = (values: number[]) => {
    const result = new Map<number, number>();
    let edge = -Infinity;
    for (const value of values.sort((a, b) => a - b)) {
      if (value - edge > precision) edge = value;
      result.set(value, edge);
    }
    return result;
  };
  const xValues = snap(local.map(({ x }) => x)), yValues = snap(local.map(({ y }) => y));
  const outline = local.map(({ x, y }) => ({ x: xValues.get(x)!, y: yValues.get(y)! }));
  const invert = ({ x, y }: Point): Point => ({ x: origin.x + axis.x * x - axis.y * y, y: origin.y + axis.y * x + axis.x * y });
  const decompose = (mirrored: boolean) => {
    const orient = ({ x, y }: Point): Point => mirrored ? { x: y, y: x } : { x, y };
    const strips = orthogonalStrips(outline.map(orient)) ?? [];
    const rectangles: typeof strips = [];
    const lastBySection = new Map<string, (typeof strips)[number]>();
    for (const strip of strips) {
      const key = `${strip.y}:${strip.y + strip.height}`;
      const last = lastBySection.get(key);
      if (last && Math.abs(last.x + last.width - strip.x) < precision) last.width = strip.x + strip.width - last.x;
      else {
        rectangles.push(strip);
        lastBySection.set(key, strip);
      }
    }
    const walls = rectangles.map(({ x, y, width, height }, index): Wall => {
      const corners = [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }].map(orient).map(invert);
      const [p0, p1, p2, p3] = corners as [Point, Point, Point, Point];
      const longX = width >= height;
      return {
        id: `${id}:${index}`, a: longX ? p0 : p1, b: longX ? p1 : p2,
        reference: mirrored ? "left" : "right", thickness: longX ? height : width,
        height: prism.z1 - prism.z0, elevation: prism.z0,
      };
    });
    return walls.every(validWall) ? walls : [];
  };
  const alternatives = [decompose(false), decompose(true)].filter((walls) => walls.length);
  return alternatives.sort((a, b) => a.length - b.length)[0] ?? [];
}

function furnitureFromScene(scene: Promob3DScene): FurnitureReference[] {
  const bounds = new Map<string, FurnitureReference>();
  scene.parts.forEach((part, i) => {
    if (part.kind !== "painel" || !part.vertices.length) return;
    const id = part.moduleId ? `modulo:${part.moduleId}` : `painel:${i}`;
    let ref = bounds.get(id);
    if (!ref) {
      ref = {
        id, name: part.moduleId ? part.module : part.description || part.name,
        min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity],
      };
      bounds.set(id, ref);
    }
    for (const vertex of part.vertices) for (const axis of [0, 1, 2] as const) {
      ref.min[axis] = Math.min(ref.min[axis], vertex[axis]);
      ref.max[axis] = Math.max(ref.max[axis], vertex[axis]);
    }
  });
  return [...bounds.values()].filter(({ min, max }) =>
    min.every((coordinate, axis) => Number.isFinite(coordinate) && Number.isFinite(max[axis]) && coordinate < max[axis]!));
}

export function environmentFromPromob(scene: Promob3DScene): { environment: EnvironmentConstruction; skipped: number } {
  let walls: Wall[] = [];
  let skipped = 0;
  for (const [index, part] of scene.parts.entries()) {
    if (part.kind !== "parede") continue;
    const id = `promob:${index}`;
    const wall = part.prism && fromPrism(part.prism, id);
    const imported = wall ? [wall] : part.prism ? orthogonalRuns(part.prism, id) : [];
    if (!imported.length) { skipped++; continue; }
    try { walls = imported.reduce(insertWall, walls); }
    catch { skipped++; }
  }
  const furniture = furnitureFromScene(scene);
  if (furniture.length > 2000) throw new Error("O arquivo contém mais de 2.000 referências de móveis.");
  return { environment: { version: 1, walls, furniture }, skipped };
}
