import { assemblyPoint, hasUnverifiedTechnicalGeometry, physicalVertices, type AssemblyRun } from "./technical-assembly";
import type { PrintPoint, PrintView } from "./promob-print";
import type { PreviewVector as Vector } from "./promob-preview-features";
import { technicalPartFaces } from "./promob-print-geometry";
import { formatMillimeters } from "./technical-detailing";

export type InstallationPoint = { name: string; position: Vector; wallId?: string };

export function installationName(id: string): string | undefined {
  if (/^S_AGUA_FRIA(?:_|$)/i.test(id)) return "Água fria";
  if (/^S_AGUA_QUENTE(?:_|$)/i.test(id)) return "Água quente";
  if (/^S_ESGOTO(?:_|$)/i.test(id)) return "Esgoto";
  if (/^S_GAS(?:_|$)/i.test(id)) return "Gás";
  if (/^S_REGISTRO(?:_|$)/i.test(id)) return "Registro";
  if (/^(?:S_)?TOMADA(?:_|$)/i.test(id)) return "Tomada";
  return undefined;
}

const horizontal = ([x, y]: Vector, [fx, fy]: PrintPoint) => -fy * x + fx * y;
const depth = ([x, y]: Vector, [fx, fy]: PrintPoint) => fx * x + fy * y;

export function nearbyInstallationPoints(run: AssemblyRun, points: InstallationPoint[]) {
  const b = run.bounds;
  const walls = new Set(run.walls?.map(({ id }) => id));
  const seen = new Set<string>();
  return points.filter(({ name, position, wallId }) => {
    if (wallId && walls.size && !walls.has(wallId)) return false;
    const x = horizontal(position, run.facing), y = depth(position, run.facing);
    if (x < b.left - 400 || x > b.right + 400 || y < b.back - 400 || y > b.front + 400) return false;
    const key = [name, ...position].join("|");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function installationPlan(run: AssemblyRun, points: InstallationPoint[], box: PrintView["box"]) {
  const b = run.bounds;
  const target = assemblyPoint(run, (b.left + b.right) / 2, (b.front + b.back) / 2, 0);
  let { left: x0, right: x1, back: y0, front: y1 } = b;
  const include = (point: Vector) => {
    const x = horizontal(point, run.facing), y = depth(point, run.facing);
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  };
  for (const { position } of points) include(position);
  // Keep neighboring wall context while the selected furniture determines the scale of the plan.
  for (const part of run.walls ?? []) for (const [x, y] of part.prism?.outline ?? []) {
    const u = horizontal([x, y, 0], run.facing), v = depth([x, y, 0], run.facing);
    x0 = Math.min(x0, Math.max(b.left - 450, u));
    x1 = Math.max(x1, Math.min(b.right + 450, u));
    y0 = Math.min(y0, Math.max(b.back - 450, v));
    y1 = Math.max(y1, Math.min(b.front + 450, v));
  }
  const [fx, fy] = run.facing;
  const view: PrintView = {
    box,
    camera: {
      target, eye: [target[0], target[1], b.top + 1000], up: [-fx, -fy, 0],
      centerX: (x0 + x1 - b.left - b.right) / 2,
      centerY: (b.back + b.front - y0 - y1) / 2,
      scale: Math.min((box.width - 18) / Math.max(1, x1 - x0), (box.height - 20) / Math.max(1, y1 - y0)),
    },
  };
  const offsets: { side: string; start: Vector; end: Vector; label: string }[] = [];
  // Measure from the rear of the furniture to the nearest wall at the run midpoint.
  const mid = (b.left + b.right) / 2;
  let wall = -Infinity;
  for (const part of run.walls ?? []) {
    const ring = part.prism?.outline ?? [];
    const intersections: number[] = [];
    for (const [index, [x, y]] of ring.entries()) {
      const [nextX, nextY] = ring[(index + 1) % ring.length]!;
      const a = horizontal([x, y, 0], run.facing);
      const c = horizontal([nextX, nextY, 0], run.facing);
      if ((a <= mid) === (c <= mid)) continue;
      const d = depth([x, y, 0], run.facing);
      const e = depth([nextX, nextY, 0], run.facing);
      intersections.push(d + (e - d) * (mid - a) / (c - a));
    }
    intersections.sort((a, c) => a - c);
    for (let index = 1; index < intersections.length; index += 2) {
      if (intersections[index - 1]! > b.back) break;
      wall = Math.max(wall, Math.min(intersections[index]!, b.back));
    }
  }
  if (Number.isFinite(wall) && b.back - wall > 1e-7 && !hasUnverifiedTechnicalGeometry(run.parts)) offsets.push({
    side: "Parede posterior", start: assemblyPoint(run, mid, wall, 0), end: assemblyPoint(run, mid, b.back, 0),
    label: formatMillimeters(b.back - wall),
  });
  return { view, offsets };
}

export function installationSection(run: AssemblyRun, stationHint?: number) {
  const b = run.bounds;
  const middle = (b.left + b.right) / 2;
  const representative = [...run.cabinetBounds].sort((a, c) =>
    Math.abs((a.left + a.right) / 2 - middle) - Math.abs((c.left + c.right) / 2 - middle),
  )[0];
  const preferred = stationHint ?? (representative ? (representative.left + representative.right) / 2 : middle);
  // Move the nominal section off vertices only when necessary. Report its actual station.
  const crossesVertex = run.parts.some((part) => physicalVertices(part).some((point) =>
    Math.abs(horizontal(point, run.facing) - preferred) < 0.01));
  const station = crossesVertex ? preferred + 0.02 : preferred;
  const lines: [PrintPoint, PrintPoint][] = [];
  const sections: { id: string; name: string; thickness: number; contours: PrintPoint[][]; lines: [PrintPoint, PrintPoint][] }[] = [];
  const omitted: string[] = [];
  for (const part of run.parts) {
    if (part.kind === "parede") continue;
    if (hasUnverifiedTechnicalGeometry([part])) { omitted.push(part.id); continue; }
    const partLines: [PrintPoint, PrintPoint][] = [];
    for (const face of technicalPartFaces(part)) {
      const hits: PrintPoint[] = [];
      for (const ring of [face.outer, ...face.holes ?? []]) for (const [i, a] of ring.entries()) {
        const c = ring[(i + 1) % ring.length]!;
        const x = horizontal(a, run.facing), y = horizontal(c, run.facing);
        if ((x <= station) === (y <= station)) continue;
        const t = (station - x) / (y - x);
        const result = a.map((v, axis) => v + (c[axis]! - v) * t) as Vector;
        hits.push([depth(result, run.facing), result[2]]);
      }
      if (hits.length < 2) continue;
      const spanX = Math.max(...hits.map(([x]) => x)) - Math.min(...hits.map(([x]) => x));
      const spanY = Math.max(...hits.map(([, y]) => y)) - Math.min(...hits.map(([, y]) => y));
      const axis = spanX > spanY ? 0 : 1;
      hits.sort((a, c) => a[axis] - c[axis]);
      for (let i = 1; i < hits.length; i += 2) {
        const a = hits[i - 1]!, c = hits[i]!;
        if (Math.hypot(a[0] - c[0], a[1] - c[1]) > 1e-6) partLines.push([a, c]);
      }
    }
    if (!partLines.length) continue;
    lines.push(...partLines);
    sections.push({ id: part.id, name: part.name, thickness: Math.min(...part.size),
      contours: sectionContours(partLines), lines: partLines });
  }
  const depths = lines.flatMap((line) => line.map(([d]) => d));
  const levels = [...new Set(lines.flatMap((line) => line.map(([, z]) => z)))].sort((a, c) => a - c)
    .filter((z, i, values) => i === 0 || Math.abs(z - values[i - 1]!) > 1e-6);
  const depthSpan: [number, number] | null = depths.length ? [Math.min(...depths), Math.max(...depths)] : null;
  const clearHeights = levels.flatMap((z, i): [number, number][] => {
    const next = levels[i + 1];
    if (next === undefined || next - z < 120) return [];
    const occupied = sections.some(({ contours }) => contours.some((ring) => {
      const low = Math.min(...ring.map(([, h]) => h)), high = Math.max(...ring.map(([, h]) => h));
      return low <= z + 1e-6 && high >= next - 1e-6;
    }));
    return occupied ? [] : [[z, next]];
  });
  return { station, lines, sections, omitted, depthSpan, clearHeights };
}

/** Close only rings supported by actual face intersections; never bridge a missing edge. */
export function sectionContours(lines: readonly [PrintPoint, PrintPoint][]): PrintPoint[][] {
  const same = (a: PrintPoint, b: PrintPoint) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6;
  const remaining = lines.filter(([a, b], i) => !lines.slice(0, i).some(([c, d]) =>
    same(a, c) && same(b, d) || same(a, d) && same(b, c))).map(([a, b]) => [a, b] as [PrintPoint, PrintPoint]);
  const rings: PrintPoint[][] = [];
  while (remaining.length) {
    const edge = remaining.shift()!;
    const ring = [...edge];
    while (!same(ring[0]!, ring.at(-1)!)) {
      const last = ring.at(-1)!;
      const candidates = remaining.flatMap(([a, b], i) => same(a, last) || same(b, last) ? [i] : []);
      if (candidates.length !== 1) break;
      const [a, b] = remaining.splice(candidates[0]!, 1)[0]!;
      ring.push(same(a, last) ? b : a);
    }
    if (ring.length >= 4 && same(ring[0]!, ring.at(-1)!)) rings.push(ring.slice(0, -1));
  }
  return rings;
}
