/**
 * Contorno real de painéis do Promob (chanfros, recortes, curvas, furos vazados).
 * Só visual: valida a forma lida do arquivo; se falhar, o painel volta à caixa — nada é inventado.
 */
import * as Clipper from "clipper-lib";
import { bulgeArcPoints, calculateArea, hasSelfIntersection } from "./geometry";

export type P2 = [number, number];
export interface RawVertex { x: number; y: number; bulge?: number }
export type PanelShapeKind = "L" | "chanfro" | "recorte" | "curva" | "recorte vazado";

const SCALE = 1000;
const TOL = 0.5;

/** Converte vértices (bulge opcional do trecho até o próximo) em polígono; arcos viram polilinha densa. */
export function ringFromVertices(vs: RawVertex[]): { ring: P2[]; curved: boolean } {
  const ring: P2[] = [];
  let curved = false;
  vs.forEach((v, i) => {
    ring.push([v.x, v.y]);
    const b = v.bulge;
    if (typeof b === "number" && Math.abs(b) > 1e-9) {
      const n = vs[(i + 1) % vs.length]!;
      for (const p of bulgeArcPoints({ x: v.x, y: v.y }, { x: n.x, y: n.y }, b)) ring.push([p.x, p.y]);
      curved = true;
    }
  });
  return { ring: dedupe(ring), curved };
}

function dedupe(r: P2[]): P2[] {
  const out = r.filter((p, i) => { const q = r[(i + r.length - 1) % r.length]!; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6; });
  return out;
}

const area = (r: P2[]) => calculateArea({ kind: "polyline", closed: true, points: r.map(([x, y]) => ({ x, y })) });
const path = (r: P2[]) => r.map(([x, y]) => ({ X: Math.round(x * SCALE), Y: Math.round(y * SCALE) }));
function clipArea(subject: P2[][], clip: P2[][], type: number): number {
  const c = new Clipper.Clipper();
  c.AddPaths(subject.map(path), Clipper.PolyType.ptSubject, true);
  c.AddPaths(clip.map(path), Clipper.PolyType.ptClip, true);
  const sol: { X: number; Y: number }[][] = [];
  c.Execute(type, sol, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
  return sol.reduce((s, p) => s + Math.abs(Clipper.Clipper.Area(p)), 0) / (SCALE * SCALE);
}

function isAxisRect(r: P2[]): boolean {
  if (r.length !== 4) return false;
  const xs = new Set(r.map((p) => Math.round(p[0] * 100))), ys = new Set(r.map((p) => Math.round(p[1] * 100)));
  return xs.size === 2 && ys.size === 2;
}

/**
 * Valida o contorno. Devolve null quando a forma real deve ser usada, ou a mensagem do problema.
 * `lo/hi`: limites locais (LIMITS). `other`: contorno da face oposta, quando o arquivo traz.
 */
export function validatePanelShape(outer: P2[], holes: P2[][], lo: number[], hi: number[], other?: P2[] | null): string | null {
  if (outer.length < 3) return "contorno sem área";
  if (hasSelfIntersection({ kind: "polyline", closed: true, points: outer.map(([x, y]) => ({ x, y })) })) return "contorno se cruza";
  if (area(outer) < 1) return "contorno sem área";
  const [lx = 0, ly = 0] = lo, [hx = 0, hy = 0] = hi;
  if (outer.some(([x, y]) => x < lx - TOL || x > hx + TOL || y < ly - TOL || y > hy + TOL)) return "contorno fora das medidas da peça";
  for (const h of holes) {
    if (h.length < 3 || area(h) < 0.01) return "recorte sem área";
    if (hasSelfIntersection({ kind: "polyline", closed: true, points: h.map(([x, y]) => ({ x, y })) })) return "recorte se cruza";
    if (clipArea([h], [outer], Clipper.ClipType.ctDifference) > 0.01) return "recorte fora da peça";
    // Recorte encostado na borda não é furo vazado: deixaria a peça aberta.
    if (h.some((p) => outer.some((q, i) => distSeg(p, q, outer[(i + 1) % outer.length]!) < TOL))) return "recorte encosta na borda";
  }
  for (let i = 0; i < holes.length; i++) for (let j = i + 1; j < holes.length; j++)
    if (clipArea([holes[i]!], [holes[j]!], Clipper.ClipType.ctIntersection) > 0.01) return "recortes se sobrepõem";
  if (other && other.length >= 3) {
    const a = area(outer), b = area(other);
    if (Math.abs(a - b) > Math.max(1, a * 0.001)) return "faces de cima e de baixo diferentes";
    const bb = (r: P2[]) => [Math.min(...r.map((p) => p[0])), Math.min(...r.map((p) => p[1])), Math.max(...r.map((p) => p[0])), Math.max(...r.map((p) => p[1]))];
    const A = bb(outer), B = bb(other);
    if (A.some((v, k) => Math.abs(v - B[k]!) > TOL)) return "faces de cima e de baixo diferentes";
  }
  return null;
}

function distSeg(p: P2, a: P2, b: P2): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** true quando o painel precisa do contorno real (não é o retângulo simples). */
export function needsShape(outer: P2[], holes: P2[][]): boolean {
  return holes.length > 0 || !isAxisRect(outer);
}

export function classifyShape(outer: P2[], holes: P2[][], curved: boolean): PanelShapeKind {
  if (holes.length) return "recorte vazado";
  if (curved) return "curva";
  const ortho = outer.every((p, i) => { const q = outer[(i + 1) % outer.length]!; return Math.abs(p[0] - q[0]) < 1e-3 || Math.abs(p[1] - q[1]) < 1e-3; });
  if (ortho) return outer.length === 6 ? "L" : "recorte";
  return "chanfro";
}

/**
 * Triangulação de polígono com furos: fatia em faixas horizontais pelos Y dos vértices (Clipper);
 * cada fatia não tem furo e é triangulada por ear-clipping. Devolve triângulos em coordenadas locais.
 */
export function triangulateWithHoles(outer: P2[], holes: P2[][]): P2[][] {
  if (!holes.length) return earClip(outer).map((t) => t.map((k) => outer[k]!));
  const ys = [...new Set([outer, ...holes].flat().map((p) => Math.round(p[1] * SCALE)))].sort((a, b) => a - b);
  const xs = [outer, ...holes].flat().map((p) => p[0]);
  const x0 = Math.round((Math.min(...xs) - 1) * SCALE), x1 = Math.round((Math.max(...xs) + 1) * SCALE);
  const out: P2[][] = [];
  for (let i = 0; i + 1 < ys.length; i++) {
    const c = new Clipper.Clipper();
    c.AddPaths([outer, ...holes].map(path), Clipper.PolyType.ptSubject, true);
    const ya = ys[i]!, yb = ys[i + 1]!;
    c.AddPath([{ X: x0, Y: ya }, { X: x1, Y: ya }, { X: x1, Y: yb }, { X: x0, Y: yb }], Clipper.PolyType.ptClip, true);
    const sol: { X: number; Y: number }[][] = [];
    c.Execute(Clipper.ClipType.ctIntersection, sol, Clipper.PolyFillType.pftEvenOdd, Clipper.PolyFillType.pftNonZero);
    for (const piece of sol) {
      const r = piece.map((q) => [q.X / SCALE, q.Y / SCALE] as P2);
      for (const t of earClip(r)) out.push(t.map((k) => r[k]!));
    }
  }
  return out;
}

function earClip(pts: P2[]): number[][] {
  const n = pts.length;
  if (n < 3) return [];
  const idx = [...Array(n).keys()];
  const signed = pts.reduce((s, a, i) => { const b = pts[(i + 1) % n]!; return s + a[0] * b[1] - b[0] * a[1]; }, 0);
  if (signed < 0) idx.reverse();
  const cross = (a: P2, b: P2, c: P2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const out: number[][] = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < n * n) {
    let clipped = false;
    for (let k = 0; k < idx.length; k++) {
      const i0 = idx[(k + idx.length - 1) % idx.length]!, i1 = idx[k]!, i2 = idx[(k + 1) % idx.length]!;
      const a = pts[i0]!, b = pts[i1]!, c = pts[i2]!;
      if (cross(a, b, c) <= 1e-9) continue;
      if (idx.some((j) => j !== i0 && j !== i1 && j !== i2 && cross(a, b, pts[j]!) >= -1e-9 && cross(b, c, pts[j]!) >= -1e-9 && cross(c, a, pts[j]!) >= -1e-9)) continue;
      out.push([i0, i1, i2]); idx.splice(k, 1); clipped = true; break;
    }
    if (!clipped) idx.splice(0, 1);
  }
  if (idx.length === 3) out.push([...idx]);
  return out;
}

