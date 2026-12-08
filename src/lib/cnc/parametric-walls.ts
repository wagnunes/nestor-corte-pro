export type Point = { x: number; y: number };
export type Reference = "left" | "center" | "right";
export type DoorSwing = { hinge: "start" | "end"; side: "left" | "right" };
export type WallOpening = {
  id: string;
  kind: "door" | "window";
  offset: number;
  width: number;
  height: number;
  sill: number;
  swing?: DoorSwing;
};
export type Wall = {
  id: string;
  a: Point;
  b: Point;
  height: number;
  thickness: number;
  elevation: number;
  reference: Reference;
  /** Deslocamentos da segunda face para conservar as pontas em meia-esquadria. */
  ends?: { start: number; end: number };
  openings?: WallOpening[];
};
export type FurnitureReference = { id: string; name: string; min: [number, number, number]; max: [number, number, number] };
export type EnvironmentConstruction = { version: 1; walls: Wall[]; furniture: FurnitureReference[] };

const tolerance = 0.02;
export const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
export const round = (v: number) => Math.round(v * 10) / 10;
export function endpoint(a: Point, length: number, angle: number): Point {
  const radians = angle * Math.PI / 180;
  return { x: round(a.x + length * Math.cos(radians)), y: round(a.y + length * Math.sin(radians)) };
}

function wallSection(wall: Wall): Point[] {
  const length = distance(wall.a, wall.b);
  const low = wall.reference === "left" ? -wall.thickness : wall.reference === "right" ? 0 : -wall.thickness / 2;
  const high = low + wall.thickness;
  return [
    { x: 0, y: low }, { x: length, y: low },
    { x: length + (wall.ends?.end ?? 0), y: high }, { x: wall.ends?.start ?? 0, y: high },
  ];
}

function onWall(wall: Wall, { x, y }: Point): Point {
  const length = distance(wall.a, wall.b);
  const dx = (wall.b.x - wall.a.x) / length, dy = (wall.b.y - wall.a.y) / length;
  return { x: wall.a.x + dx * x - dy * y, y: wall.a.y + dy * x + dx * y };
}

export function footprint(wall: Wall): Point[] {
  return wallSection(wall).map((point) => onWall(wall, point));
}

export function openingRange(wall: Wall): { start: number; end: number } {
  const length = distance(wall.a, wall.b);
  return { start: Math.max(0, wall.ends?.start ?? 0), end: Math.min(length, length + (wall.ends?.end ?? 0)) };
}

function validOpening(opening: WallOpening, wall: Wall): boolean {
  const { start, end } = openingRange(wall);
  return opening && typeof opening.id === "string" && Boolean(opening.id) &&
    (opening.kind === "door" || opening.kind === "window") &&
    [opening.offset, opening.width, opening.height, opening.sill].every(Number.isFinite) &&
    opening.offset >= start - tolerance && opening.offset + opening.width <= end + tolerance &&
    opening.width >= 1 && opening.height >= 1 && opening.sill >= 0 &&
    (opening.kind === "window" || opening.sill === 0) && opening.sill + opening.height <= wall.height &&
    (opening.swing === undefined || (opening.kind === "door" && opening.swing !== null &&
      (opening.swing.hinge === "start" || opening.swing.hinge === "end") &&
      (opening.swing.side === "left" || opening.swing.side === "right")));
}

function openingsOverlap(a: WallOpening, b: WallOpening): boolean {
  return a.offset < b.offset + b.width && b.offset < a.offset + a.width &&
    a.sill < b.sill + b.height && b.sill < a.sill + a.height;
}

export function validWall(w: Wall): boolean {
  if (!w || typeof w.id !== "string" || !w.id || !w.a || !w.b ||
    ![w.a.x, w.a.y, w.b.x, w.b.y, w.height, w.thickness, w.elevation].every(Number.isFinite) ||
    distance(w.a, w.b) < 1 || w.height <= 0 || w.thickness <= 0 || !["left", "center", "right"].includes(w.reference)) return false;
  if (w.ends !== undefined && (!w.ends || ![w.ends.start, w.ends.end].every(Number.isFinite) ||
    distance(w.a, w.b) + w.ends.end - w.ends.start < 1)) return false;
  return w.openings === undefined || (Array.isArray(w.openings) && w.openings.length <= 100 &&
    w.openings.every((opening, i) => validOpening(opening, w) &&
      !w.openings!.slice(0, i).some((other) => opening.id === other.id || openingsOverlap(opening, other))));
}

export function changeOpening(wall: Wall, opening: WallOpening): Wall {
  if (!validOpening(opening, wall)) throw new Error("O vão precisa caber entre as extremidades, o piso e o topo da parede.");
  const others = (wall.openings ?? []).filter((other) => other.id !== opening.id);
  if (others.some((other) => openingsOverlap(opening, other))) throw new Error("Este vão se sobrepõe a outro.");
  if (others.length >= 100) throw new Error("Limite de 100 vãos por parede.");
  return { ...wall, openings: [...others, opening].sort((a, b) => a.offset - b.offset || a.sill - b.sill) };
}

export function openingFootprint(wall: Wall, opening: WallOpening): Point[] {
  const section = wallSection(wall);
  const x0 = opening.offset, x1 = opening.offset + opening.width, low = section[0]!.y, high = section[2]!.y;
  return [{ x: x0, y: low }, { x: x1, y: low }, { x: x1, y: high }, { x: x0, y: high }].map((point) => onWall(wall, point));
}

function clipAtX(polygon: Point[], x: number, direction: -1 | 1): Point[] {
  return polygon.flatMap((point, i) => {
    const previous = polygon[(i + polygon.length - 1) % polygon.length]!;
    const inside = (point.x - x) * direction >= 0;
    const wasInside = (previous.x - x) * direction >= 0;
    if (inside === wasInside) return inside ? [point] : [];
    const crossing = { x, y: previous.y + (point.y - previous.y) * (x - previous.x) / (point.x - previous.x) };
    return inside ? [crossing, point] : [crossing];
  });
}

/** Volumes sólidos ao redor dos vãos, no mesmo referencial da planta. */
export function wallSolids(wall: Wall): { outline: Point[]; elevation: number; height: number }[] {
  const openings = wall.openings ?? [];
  if (!openings.length) return [{ outline: footprint(wall), elevation: wall.elevation, height: wall.height }];
  const section = wallSection(wall);
  const xValues = section.map(({ x }) => x);
  const stops = [...new Set([Math.min(...xValues), Math.max(...xValues), ...openings.flatMap((o) => [o.offset, o.offset + o.width])])]
    .sort((a, b) => a - b);
  return stops.slice(1).flatMap((x1, i) => {
    const x0 = stops[i]!;
    const midpoint = (x0 + x1) / 2;
    const outline = clipAtX(clipAtX(section, x0, 1), x1, -1).map((point) => onWall(wall, point));
    const active = openings.filter((o) => midpoint > o.offset && midpoint < o.offset + o.width).sort((a, b) => a.sill - b.sill);
    const result: ReturnType<typeof wallSolids> = [];
    let base = 0;
    for (const opening of active) {
      if (opening.sill > base) result.push({ outline, elevation: wall.elevation + base, height: opening.sill - base });
      base = opening.sill + opening.height;
    }
    if (wall.height > base) result.push({ outline, elevation: wall.elevation + base, height: wall.height - base });
    return result;
  });
}

export function snapPoint(p: Point, walls: Wall[], tolerance: number, grid: number): Point {
  let best = p, d = tolerance;
  for (const w of walls) for (const q of [w.a, w.b]) {
    const n = distance(p, q);
    if (n <= d) { best = q; d = n; }
  }
  if (best !== p) return { ...best };
  for (const w of walls) {
    const dx = w.b.x - w.a.x, dy = w.b.y - w.a.y;
    const t = Math.max(0, Math.min(1, ((p.x - w.a.x) * dx + (p.y - w.a.y) * dy) / (dx * dx + dy * dy)));
    const q = { x: w.a.x + t * dx, y: w.a.y + t * dy }, n = distance(p, q);
    if (n <= d) { best = q; d = n; }
  }
  return best !== p ? { x: round(best.x), y: round(best.y) }
    : grid > 0 ? { x: Math.round(p.x / grid) * grid, y: Math.round(p.y / grid) * grid } : p;
}

export function insertWall(walls: Wall[], wall: Wall): Wall[] {
  if (walls.length >= 2000) throw new Error("Limite de 2.000 paredes por ambiente.");
  if (!validWall(wall) || walls.some((w) => w.id === wall.id ||
    (distance(w.a, wall.a) < .1 && distance(w.b, wall.b) < .1) ||
    (distance(w.b, wall.a) < .1 && distance(w.a, wall.b) < .1))) throw new Error("Parede inválida ou duplicada.");
  return [...walls, wall];
}

export function editWall(walls: Wall[], next: Wall): Wall[] {
  const old = walls.find((w) => w.id === next.id);
  if (!old || !validWall(next)) throw new Error("Dimensões inválidas. Confira também os vãos da parede.");
  const move = (p: Point) => distance(p, old.a) < .1 ? next.a : distance(p, old.b) < .1 ? next.b : p;
  const result = walls.map((w) => w.id === next.id ? next : { ...w, a: move(w.a), b: move(w.b) });
  return result.reduce(insertWall, [] as Wall[]);
}

export function parseEnvironment(raw: string): EnvironmentConstruction {
  const data: unknown = JSON.parse(raw);
  if (!data || typeof data !== "object" || !("version" in data) || data.version !== 1 ||
    !("walls" in data) || !Array.isArray(data.walls) || data.walls.length > 2000) throw new Error("Arquivo de ambiente inválido.");
  const furniture = "furniture" in data ? data.furniture : [];
  if (!Array.isArray(furniture) || furniture.length > 2000 || furniture.some((item: FurnitureReference) =>
    !item || typeof item.id !== "string" || typeof item.name !== "string" ||
    ![item.min, item.max].every((point) => Array.isArray(point) && point.length === 3 && point.every(Number.isFinite)) ||
    !item.min.every((coordinate, index) => coordinate < item.max[index]!)) ||
    new Set(furniture.map((item: FurnitureReference) => item.id)).size !== furniture.length) throw new Error("Referências de móveis inválidas.");
  return { version: 1, walls: data.walls.reduce(insertWall, [] as Wall[]), furniture };
}

export function parseWalls(raw: string): Wall[] {
  return parseEnvironment(raw).walls;
}
