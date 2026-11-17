/** Visualization only: finite perpendicular face intersections, in scene millimetres.
 * No React, WebGL or manufacturing dependencies. Unsupported shapes are skipped.
 */
export type ContactPoint = [number, number, number];
export interface ContactPanel {
  vertices: readonly ContactPoint[];
  kind?: string;
  moduleId?: string;
  shape?: unknown;
  shapeIssue?: string;
  prism?: unknown;
}
export interface PanelContactLine {
  a: ContactPoint;
  b: ContactPoint;
  panels: [number, number];
}
export interface ContactOptions {
  hidden?: ReadonlySet<number>;
  activeModule?: string;
  explode?: number;
  center?: readonly number[];
}
// Sub-millimetre import rounding only, never a furniture assembly gap.
export const PANEL_CONTACT_TOLERANCE_MM = 0.2;
const EPS = 1e-6;
const dot = (a: ContactPoint, b: ContactPoint) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: ContactPoint, b: ContactPoint): ContactPoint => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: ContactPoint, b: ContactPoint): ContactPoint => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: ContactPoint, s: number): ContactPoint => [a[0] * s, a[1] * s, a[2] * s];
const cross = (a: ContactPoint, b: ContactPoint): ContactPoint => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
interface Face { o: ContactPoint; u: ContactPoint; v: ContactPoint; n: ContactPoint; w: number; h: number }
interface Box { index: number; lo: ContactPoint; hi: ContactPoint; faces: Face[] }

function boxFor(panel: ContactPanel, index: number, options: ContactOptions): Box | null {
  if (panel.kind === "parede" || panel.prism || panel.shape || panel.shapeIssue || panel.vertices.length !== 8) return null;
  if (options.hidden?.has(index) || (options.activeModule && (panel.moduleId || "Sem módulo") !== options.activeModule)) return null;
  if (panel.vertices.some((p) => p.length !== 3 || p.some((v) => !Number.isFinite(v)))) return null;
  const origin = panel.vertices[0];
  const x = panel.vertices[4], y = panel.vertices[2], z = panel.vertices[1];
  if (!origin || !x || !y || !z) return null;
  const edges = [sub(x, origin), sub(y, origin), sub(z, origin)];
  const lengths = edges.map((e) => Math.hypot(...e));
  if (lengths.some((l) => l <= EPS)) return null;
  const axes = edges.map((e, k) => scale(e, 1 / (lengths[k] ?? 1)));
  const ax = axes[0], ay = axes[1], az = axes[2];
  if (!ax || !ay || !az || Math.max(Math.abs(dot(ax, ay)), Math.abs(dot(ax, az)), Math.abs(dot(ay, az))) > 1e-4) return null;
  // Do not silently turn a skewed/non-prismatic eight-vertex shape into a box.
  for (let i = 0; i < 8; i++) {
    let expected = origin;
    for (let k = 0; k < 3; k++) {
      const e = edges[k];
      if (e && (i & (4 >> k))) expected = add(expected, e);
    }
    const actual = panel.vertices[i];
    if (!actual || Math.hypot(...sub(expected, actual)) > PANEL_CONTACT_TOLERANCE_MM) return null;
  }
  const pc = panel.vertices.reduce((s, p) => add(s, scale(p, 1 / 8)), [0, 0, 0] as ContactPoint);
  const off = pc.map((p, k) => (p - (options.center?.[k] ?? 0)) * (options.explode ?? 0) * 1.2) as ContactPoint;
  const vertices = panel.vertices.map((p) => add(p, off));
  const faces: Face[] = [];
  for (let k = 0; k < 3; k++) {
    const other = [0, 1, 2].filter((i) => i !== k);
    const uIndex = other[0], vIndex = other[1];
    if (uIndex === undefined || vIndex === undefined) continue;
    const u = axes[uIndex], v = axes[vIndex], n = axes[k];
    const w = lengths[uIndex], h = lengths[vIndex];
    if (!u || !v || !n || w === undefined || h === undefined) continue;
    for (const side of [0, 1]) {
      const o = vertices[side * (4 >> k)];
      if (o) faces.push({ o, u, v, n, w, h });
    }
  }
  const lo = [0, 1, 2].map((k) => Math.min(...vertices.map((p) => p[k] ?? 0))) as ContactPoint;
  const hi = [0, 1, 2].map((k) => Math.max(...vertices.map((p) => p[k] ?? 0))) as ContactPoint;
  return { index, lo, hi, faces };
}

/** Clip an infinite plane/plane line to BOTH finite local face rectangles. */
function faceContact(a: Face, b: Face): [ContactPoint, ContactPoint] | null {
  if (Math.abs(dot(a.n, b.n)) > 1e-4) return null;
  const direction = cross(a.n, b.n), norm = dot(direction, direction);
  if (norm < EPS) return null;
  const origin = scale(add(scale(cross(b.n, direction), dot(a.n, a.o)), scale(cross(direction, a.n), dot(b.n, b.o))), 1 / norm);
  let lo = -Infinity, hi = Infinity;
  for (const face of [a, b]) {
    for (const [axis, length] of [[face.u, face.w], [face.v, face.h]] as const) {
      const base = dot(sub(origin, face.o), axis), slope = dot(direction, axis);
      if (Math.abs(slope) < EPS) {
        if (base < -PANEL_CONTACT_TOLERANCE_MM || base > length + PANEL_CONTACT_TOLERANCE_MM) return null;
      } else {
        const t0 = -base / slope, t1 = (length - base) / slope;
        lo = Math.max(lo, Math.min(t0, t1)); hi = Math.min(hi, Math.max(t0, t1));
      }
    }
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi - lo <= EPS) return null;
  return [add(origin, scale(direction, lo)), add(origin, scale(direction, hi))];
}

/** Sweep AABBs before testing 36 face pairs; computed on geometry changes, not camera frames. */
export function panelContactLines(panels: readonly ContactPanel[], options: ContactOptions = {}): PanelContactLine[] {
  const boxes = panels.flatMap((panel, index) => { const b = boxFor(panel, index, options); return b ? [b] : []; });
  const extents = [0, 1, 2].map((k) => boxes.length ? Math.max(...boxes.map((b) => b.hi[k] ?? 0)) - Math.min(...boxes.map((b) => b.lo[k] ?? 0)) : 0);
  const sweep = extents.indexOf(Math.max(...extents));
  boxes.sort((a, b) => (a.lo[sweep] ?? 0) - (b.lo[sweep] ?? 0) || a.index - b.index);
  const result: PanelContactLine[] = [], seen = new Set<string>();
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i];
    if (!a) continue;
    for (let j = i + 1; j < boxes.length; j++) {
      const b = boxes[j];
      if (!b) continue;
      if ((b.lo[sweep] ?? 0) > (a.hi[sweep] ?? 0) + PANEL_CONTACT_TOLERANCE_MM) break;
      if ([0, 1, 2].some((k) => (a.lo[k] ?? 0) > (b.hi[k] ?? 0) + PANEL_CONTACT_TOLERANCE_MM || (b.lo[k] ?? 0) > (a.hi[k] ?? 0) + PANEL_CONTACT_TOLERANCE_MM)) continue;
      for (const fa of a.faces) for (const fb of b.faces) {
        const segment = faceContact(fa, fb);
        if (!segment) continue;
        const [p, q] = segment;
        const key = [p, q].map((v) => v.map((x) => Math.round(x * 10000)).join(",")).sort().join("|");
        if (seen.has(key)) continue;
        seen.add(key); result.push({ a: p, b: q, panels: [a.index, b.index] });
      }
    }
  }
  return result;
}