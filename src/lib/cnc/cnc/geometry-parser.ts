/** GeometryParser: produz trajetórias (linhas + arcos reais) em coordenadas da chapa. */
import * as Clipper from "clipper-lib";
import type { CncPath, Pt, Seg } from "./types";

/** Contorno externo retangular deslocado para fora pelo raio da ferramenta, com cantos retos (CCW). */
export function rectOutsidePath(x0: number, y0: number, x1: number, y1: number, r: number): CncPath {
  const segs: Seg[] = [
    { kind: "line", x: x1 + r, y: y1 + r },
    { kind: "line", x: x0 - r, y: y1 + r },
    { kind: "line", x: x0 - r, y: y0 - r },
    { kind: "line", x: x1 + r, y: y0 - r },
  ];
  return { start: { x: x1 + r, y: y0 - r }, segs, closed: true };
}

function signedArea(p: Pt[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[i]!;
    const w = p[(i + 1) % p.length]!;
    a += q.x * w.y - w.x * q.y;
  }
  return a / 2;
}

const CLIP_SCALE = 1000;

/**
 * Offset de polígono via Clipper (jtMiter, etClosedPolygon): nunca invade o contorno
 * nominal em quinas agudas/côncavas. outward=true desloca para fora. Resultado CCW.
 */
export function polygonOffsetPath(points: Pt[], r: number, outward: boolean): CncPath | null {
  let p = points.filter((q, i) => i === 0 || Math.hypot(q.x - points[i - 1]!.x, q.y - points[i - 1]!.y) > 1e-6);
  if (p.length > 2 && Math.hypot(p[0]!.x - p[p.length - 1]!.x, p[0]!.y - p[p.length - 1]!.y) < 1e-6) p = p.slice(0, -1);
  if (p.length < 3) return null;
  if (signedArea(p) < 0) p = [...p].reverse();
  const d = outward ? r : -r;
  const co = new Clipper.ClipperOffset(2.0, 0.05 * CLIP_SCALE);
  co.AddPath(
    p.map((q) => ({ X: Math.round(q.x * CLIP_SCALE), Y: Math.round(q.y * CLIP_SCALE) })),
    Clipper.JoinType.jtMiter,
    Clipper.EndType.etClosedPolygon,
  );
  const sol: { X: number; Y: number }[][] = [];
  co.Execute(sol, d * CLIP_SCALE);
  if (!sol.length) return null;
  let best = sol[0]!;
  let bestA = Math.abs(Clipper.Clipper.Area(best));
  for (const s of sol) {
    const a = Math.abs(Clipper.Clipper.Area(s));
    if (a > bestA) { best = s; bestA = a; }
  }
  let out: Pt[] = best.map((q) => ({ x: q.X / CLIP_SCALE, y: q.Y / CLIP_SCALE }));
  if (out.length < 3) return null;
  if (signedArea(out) < 0) out = out.reverse();
  const segs: Seg[] = out.slice(1).map((q) => ({ kind: "line" as const, x: q.x, y: q.y }));
  segs.push({ kind: "line", x: out[0]!.x, y: out[0]!.y });
  return { start: out[0]!, segs, closed: true };
}

/** normal externa (à direita) de a→b para polígono CCW */
function normal(a: Pt, b: Pt): Pt {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = Math.hypot(dx, dy) || 1;
  return { x: dy / l, y: -dx / l };
}

/** Círculo completo como dois arcos G3 (CCW). */
export function circlePath(cx: number, cy: number, radius: number): CncPath {
  return {
    start: { x: cx + radius, y: cy },
    segs: [
      { kind: "arc", x: cx - radius, y: cy, cx, cy, cw: false },
      { kind: "arc", x: cx + radius, y: cy, cx, cy, cw: false },
    ],
    closed: true,
  };
}

/**
 * Esvaziamento de retângulo (rasgo, canal, pocket): passadas paralelas ao eixo maior,
 * a ferramenta fica sempre dentro do retângulo. Retorna null se a ferramenta não cabe.
 */
export function rectClearPaths(x0: number, y0: number, x1: number, y1: number, toolD: number): CncPath[] | null {
  const w = x1 - x0;
  const h = y1 - y0;
  const r = toolD / 2;
  const tol = 0.01;
  if (Math.min(w, h) + tol < toolD) return null;
  const alongX = w >= h;
  const long0 = (alongX ? x0 : y0) + r;
  const long1 = (alongX ? x1 : y1) - r;
  const c0 = (alongX ? y0 : x0) + r;
  const c1 = (alongX ? y1 : x1) - r;
  const span = Math.max(0, c1 - c0);
  const passes = span < tol ? 1 : Math.ceil(span / (toolD * 0.8)) + 1;
  const step = passes > 1 ? span / (passes - 1) : 0;
  const pts: Pt[] = [];
  for (let i = 0; i < passes; i++) {
    const c = passes === 1 ? (c0 + c1) / 2 : c0 + step * i;
    const a = i % 2 === 0 ? long0 : long1;
    const b = i % 2 === 0 ? long1 : long0;
    pts.push(alongX ? { x: a, y: c } : { x: c, y: a });
    pts.push(alongX ? { x: b, y: c } : { x: c, y: b });
  }
  return [{ start: pts[0]!, segs: pts.slice(1).map((p) => ({ kind: "line" as const, x: p.x, y: p.y })), closed: false }];
}

export function lineMarkPath(a: Pt, b: Pt): CncPath {
  return { start: a, segs: [{ kind: "line", x: b.x, y: b.y }], closed: false };
}
