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
  if (outer.length < 3 || area(outer) < 1) return "contorno sem área";
  if (hasSelfIntersection({ kind: "polyline", closed: true, points: outer.map(([x, y]) => ({ x, y })) })) return "contorno se cruza";
  if (outer.some(([x, y]) => x < lo[0] - TOL || x > hi[0] + TOL || y < lo[1] - TOL || y > hi[1] + TOL)) return "contorno fora das medidas da peça";
  for (const h of holes) {
    if (h.length < 3 || area(h) < 0.01) return "recorte sem área";
    if (hasSelfIntersection({ kind: "polyline", closed: true, points: h.map(([x, y]) => ({ x, y })) })) return "recorte se cruza";
    if (clipArea([h], [outer], Clipper.ClipType.ctDifference) > 0.01) return "recorte fora da peça";
    // Recorte encostado na borda não é furo vazado: deixaria a peça aberta.
    const inner = Clipper.Clipper.MinkowskiSum ? null : null; void inner;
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

/** Triangulação de polígono com furos (ponte furo→contorno + ear-clipping). Devolve [anel, vértice] por canto. */
export function triangulateWithHoles(outer: P2[], holes: P2[][]): [number, number][][] {
  const signed = (r: P2[]) => r.reduce((s, a, i) => { const b = r[(i + 1) % r.length]!; return s + a[0] * b[1] - b[0] * a[1]; }, 0);
  // Contorno CCW, furos CW.
  let poly: [number, number][] = outer.map((_, i) => [0, i]);
  if (signed(outer) < 0) poly.reverse();
  const pt = (v: [number, number]) => (v[0] === 0 ? outer : holes[v[0] - 1]!)[v[1]]!;
  const order = holes.map((h, i) => ({ i, mx: Math.max(...h.map((p) => p[0])) })).sort((a, b) => b.mx - a.mx);
  for (const { i } of order) {
    const h = holes[i]!;
    let ring: [number, number][] = h.map((_, k) => [i + 1, k]);
    if (signed(h) > 0) ring.reverse();
    let hi = 0;
    ring.forEach((v, k) => { if (pt(v)[0] > pt(ring[hi]!)[0]) hi = k; });
    const hp = pt(ring[hi]!);
    // Vértice do polígono atual visível mais próximo.
    let best = -1, bestD = Infinity;
    poly.forEach((v, k) => {
      const p = pt(v), d = Math.hypot(p[0] - hp[0], p[1] - hp[1]);
      if (d >= bestD) return;
      const blocked = [poly, ...holes.map((hh, j) => hh.map((_, m) => [j + 1, m] as [number, number]))].some((r) =>
        r.some((a, m) => { const b = r[(m + 1) % r.length]!; const A = pt(a), B = pt(b);
          if (same(A, p) || same(B, p) || same(A, hp) || same(B, hp)) return false; return crosses(hp, p, A, B); }));
      if (!blocked) { best = k; bestD = d; }
    });
    if (best < 0) best = 0;
    ring = [...ring.slice(hi), ...ring.slice(0, hi), ring[hi]!];
    poly = [...poly.slice(0, best + 1), ...ring, poly[best]!, ...poly.slice(best + 1)];
  }
  const pts = poly.map(pt);
  const out: [number, number][][] = [];
  const idx = [...pts.keys()];
  const cross = (a: P2, b: P2, c: P2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  let guard = 0;
  while (idx.length > 3 && guard++ < pts.length * pts.length) {
    let clipped = false;
    for (let k = 0; k < idx.length; k++) {
      const i0 = idx[(k + idx.length - 1) % idx.length]!, i1 = idx[k]!, i2 = idx[(k + 1) % idx.length]!;
      const a = pts[i0]!, b = pts[i1]!, c = pts[i2]!;
      if (cross(a, b, c) <= 1e-9) continue;
      const bad = idx.some((j) => {
        if (j === i0 || j === i1 || j === i2) return false;
        const p = pts[j]!; if (same(p, a) || same(p, b) || same(p, c)) return false;
        return cross(a, b, p) >= -1e-9 && cross(b, c, p) >= -1e-9 && cross(c, a, p) >= -1e-9;
      });
      if (bad) continue;
      out.push([poly[i0]!, poly[i1]!, poly[i2]!]); idx.splice(k, 1); clipped = true; break;
    }
    if (!clipped) idx.splice(0, 1);
  }
  if (idx.length === 3) out.push(idx.map((j) => poly[j]!));
  return out;
}

const same = (a: P2, b: P2) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;
function crosses(p1: P2, p2: P2, p3: P2, p4: P2): boolean {
  const d = (a: P2, b: P2, c: P2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const d1 = d(p3, p4, p1), d2 = d(p3, p4, p2), d3 = d(p1, p2, p3), d4 = d(p1, p2, p4);
  return ((d1 > 1e-9 && d2 < -1e-9) || (d1 < -1e-9 && d2 > 1e-9)) && ((d3 > 1e-9 && d4 < -1e-9) || (d3 < -1e-9 && d4 > 1e-9));
}
