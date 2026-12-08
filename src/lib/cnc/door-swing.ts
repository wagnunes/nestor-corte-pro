import { openingFootprint, openingRange, type FurnitureReference, type Point, type Wall, type WallOpening } from "./parametric-walls";

export type DoorSector = { hinge: Point; closed: Point; open: Point; radius: number; bottom: number; top: number };

const epsilon = 0.02; // mm, mesma tolerância do vão na parede

export function doorSector(wall: Wall, opening: WallOpening): DoorSector | null {
  const { swing, width, height, offset } = opening;
  const { start, end } = openingRange(wall);
  if (opening.kind !== "door" || !swing || !Number.isFinite(width) || !Number.isFinite(height) || !Number.isFinite(offset) ||
    width < 1 || height < 1 || height > wall.height || offset < start - epsilon || offset + width > end + epsilon) return null;

  const [lowStart, lowEnd, highEnd, highStart] = openingFootprint(wall, opening) as [Point, Point, Point, Point];
  const [first, last] = swing.side === "left" ? [highStart, highEnd] : [lowStart, lowEnd];
  const [hinge, closed] = swing.hinge === "start" ? [first, last] : [last, first];
  // O sentido segue a parede de A a B. A folha gira junto à face de abertura.
  const normal = (swing.side === "left" ? 1 : -1) * width / wall.thickness;
  return {
    hinge, closed, radius: width, bottom: wall.elevation, top: wall.elevation + height,
    open: { x: hinge.x + (highStart.x - lowStart.x) * normal, y: hinge.y + (highStart.y - lowStart.y) * normal },
  };
}

function positiveHalfPlane(polygon: Point[], axis: "x" | "y"): Point[] {
  return polygon.flatMap((point, i) => {
    const previous = polygon[(i + polygon.length - 1) % polygon.length]!;
    const inside = point[axis] >= 0, previousInside = previous[axis] >= 0;
    if (inside === previousInside) return inside ? [point] : [];
    const t = -previous[axis] / (point[axis] - previous[axis]);
    const crossing = { x: previous.x + (point.x - previous.x) * t, y: previous.y + (point.y - previous.y) * t, [axis]: 0 };
    return inside ? [crossing, point] : [crossing];
  });
}

/** Confere a distância ao arco real após recortar o volume ao quadrante do giro. */
export function furnitureInDoorSwing(sector: DoorSector, furniture: readonly FurnitureReference[]): FurnitureReference[] {
  const { hinge, closed, open, radius, bottom, top } = sector;
  const project = (x: number, y: number): Point => ({
    x: ((x - hinge.x) * (closed.x - hinge.x) + (y - hinge.y) * (closed.y - hinge.y)) / radius,
    y: ((x - hinge.x) * (open.x - hinge.x) + (y - hinge.y) * (open.y - hinge.y)) / radius,
  });
  return furniture.filter(({ min: [x0, y0, z0], max: [x1, y1, z1] }) => {
    if (z0 >= top || z1 <= bottom || x0 > hinge.x + radius || x1 < hinge.x - radius ||
      y0 > hinge.y + radius || y1 < hinge.y - radius) return false;
    const projected = [project(x0, y0), project(x1, y0), project(x1, y1), project(x0, y1)];
    const polygon = positiveHalfPlane(positiveHalfPlane(projected, "x"), "y");
    return polygon.some((point, index) => {
      const next = polygon[(index + 1) % polygon.length]!;
      const dx = next.x - point.x, dy = next.y - point.y;
      const lengthSquared = dx * dx + dy * dy;
      const t = lengthSquared ? Math.max(0, Math.min(1, -(point.x * dx + point.y * dy) / lengthSquared)) : 0;
      return Math.hypot(point.x + dx * t, point.y + dy * t) <= radius + epsilon;
    });
  });
}
