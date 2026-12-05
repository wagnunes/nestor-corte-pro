import type { Point } from "./geometry";

const MAX_POINTS = 4096;
type Curve = { pts: Point[]; closed: boolean };

export function sampleDxfEllipse(center: Point, axis: Point, ratio: number, start: number, end: number, tolerance: number): Curve | null {
  const radius = Math.hypot(axis.x, axis.y);
  if (![center.x, center.y, radius, ratio, start, end, tolerance].every(Number.isFinite)
    || radius <= 0 || ratio <= 0 || ratio > 1 || tolerance <= 0) return null;
  const full = 2 * Math.PI;
  const sweep = ((end - start) % full + full) % full || full;
  const closed = full - sweep < 1e-8;
  // The major radius bounds the error of the same angular subdivision on the ellipse.
  const n = Math.max(12, Math.ceil(sweep / (2 * Math.acos(Math.max(-1, 1 - tolerance / radius)))));
  if (n > MAX_POINTS) throw new Error("A elipse DXF excede o limite de pontos.");
  const pts = Array.from({length: n + (closed ? 0 : 1)}, (_, i) => {
    const t = start + i / n * sweep;
    return {x:center.x + axis.x*Math.cos(t) - axis.y*ratio*Math.sin(t),
      y:center.y + axis.y*Math.cos(t) + axis.x*ratio*Math.sin(t)};
  });
  return {pts, closed};
}

export function sampleDxfSpline(xs: number[], ys: number[], knots: number[], weights: number[],
  degree: number, closed: boolean, tolerance: number): Curve | null {
  const count = xs.length;
  if (!Number.isInteger(degree) || degree < 1 || degree > 10 || count <= degree || count > MAX_POINTS || ys.length !== count
    || knots.length !== count + degree + 1 || ![...xs, ...ys, ...knots].every(Number.isFinite)
    || knots.some((k, i) => i > 0 && k < knots[i-1]!)
    || (weights.length > 0 && (weights.length !== count || weights.some((w) => !Number.isFinite(w) || w <= 0)))) return null;
  const evaluate = (t: number, span: number): Point => {
    const values = Array.from({length:degree+1}, (_, j) => {
      const i = span - degree + j, w = weights[i] ?? 1;
      return [xs[i]!*w, ys[i]!*w, w];
    });
    for (let r=1; r<=degree; r++) for (let j=degree; j>=r; j--) {
      const i = span - degree + j;
      const denominator = knots[i + degree - r + 1]! - knots[i]!;
      const alpha = denominator > 0 ? (t-knots[i]!) / denominator : 0;
      values[j] = values[j-1]!.map((v,k) => (1-alpha)*v + alpha*values[j]![k]!);
    }
    const [x,y,w] = values[degree]!;
    return {x:x!/w!, y:y!/w!};
  };
  const pts: Point[] = [];
  const distance = (p:Point, a:Point, b:Point) => {
    const dx=b.x-a.x, dy=b.y-a.y;
    const u=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy || 1)));
    return Math.hypot(p.x-a.x-u*dx,p.y-a.y-u*dy);
  };
  const subdivide = (lo:number, hi:number, a:Point, b:Point, span:number, level:number) => {
    if (pts.length >= MAX_POINTS) throw new Error("A spline DXF excede o limite de pontos.");
    const mid=(lo+hi)/2, m=evaluate(mid,span);
    const error=Math.max(distance(m,a,b), distance(evaluate((lo+mid)/2,span),a,b),
      distance(evaluate((mid+hi)/2,span),a,b));
    if (error <= tolerance) { pts.push(b); return; }
    if (level >= 18) throw new Error("A spline DXF não atingiu a tolerância escolhida.");
    subdivide(lo,mid,a,m,span,level+1); subdivide(mid,hi,m,b,span,level+1);
  };
  for (let span=degree; span<count; span++) {
    const lo=knots[span]!, hi=knots[span+1]!;
    if (lo===hi) continue;
    const a=evaluate(lo,span);
    const prev=pts.at(-1);
    if (!prev) pts.push(a);
    else if (Math.hypot(prev.x-a.x, prev.y-a.y)>tolerance) return null;
    subdivide(lo,hi,a,evaluate(hi,span),span,0);
  }
  if (pts.length < 2 || pts.some(({x,y})=>!Number.isFinite(x)||!Number.isFinite(y))) return null;
  if (closed) {
    const a=pts[0]!, b=pts.at(-1)!;
    if (Math.hypot(a.x-b.x,a.y-b.y)>tolerance) return null;
    pts.pop();
  }
  return {pts,closed};
}
