import type { CncPath, Seg } from "./types";

type Point = { x: number; y: number };
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Reconstrói arcos circulares somente em caminhos poligonais F4G.
 * Erro radial absoluto <=0,04 mm; segmentos curtos, sem inversão de sentido,
 * arcos de até 90°, raios >=3 mm. Remove pontos repetidos e aceita\n * sequências circulares curtas (a partir de 3 segmentos). Em dúvida mantém G1.
 */
export function fitF4gInnerArcs(path: CncPath): CncPath {
  if (!path.segs.length || path.segs.some((s) => s.kind !== "line")) return path;
  // Pontos consecutivos idênticos ou submicrométricos produzem G1 sem deslocamento\n  // e interrompem o ajuste circular nas junções. Preserva o último ponto exato.\n  const raw: Point[] = [path.start, ...path.segs.map((s) => ({ x: s.x, y: s.y }))];\n  const pts: Point[] = [raw[0]!];\n  for (let n = 1; n < raw.length; n++) {\n    const p = raw[n]!;\n    if (dist(pts[pts.length - 1]!, p) > 0.001 || n === raw.length - 1) pts.push(p);\n  }
  const out: Seg[] = [];
  let i = 0;
  while (i < pts.length - 1) {
    let best: Seg | null = null;
    let bestJ = i + 1;
    const end = Math.min(pts.length - 1, i + 120);
    for (let j = i + 3; j <= end; j++) {
      const a = pts[i]!, b = pts[Math.floor((i + j) / 2)]!, c = pts[j]!;
      const twice = 2 * ((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x));
      if (Math.abs(twice) < 1e-5) continue;
      const u = (b.x-a.x)**2+(b.y-a.y)**2;
      const v = (c.x-a.x)**2+(c.y-a.y)**2;
      const cx = a.x + (u*(c.y-a.y)-v*(b.y-a.y))/twice;
      const cy = a.y + (v*(b.x-a.x)-u*(c.x-a.x))/twice;
      const radius = Math.hypot(a.x-cx,a.y-cy);
      if (radius < 3 || !Number.isFinite(radius)) continue;
      const cw = twice < 0;
      let sweep = 0;
      let prev = Math.atan2(a.y-cy,a.x-cx);
      let valid = true;
      for (let k=i+1;k<=j;k++) {
        const p=pts[k]!, q=pts[k-1]!;
        if (dist(p,q) > 8 || dist(p,q) < 0.00001 || Math.abs(Math.hypot(p.x-cx,p.y-cy)-radius) > 0.04) { valid=false; break; }
        const angle=Math.atan2(p.y-cy,p.x-cx);
        let delta=angle-prev;
        while(delta>Math.PI) delta-=Math.PI*2;
        while(delta< -Math.PI) delta+=Math.PI*2;
        if ((cw && delta >= -1e-8) || (!cw && delta <= 1e-8)) { valid=false; break; }
        sweep += Math.abs(delta);
        prev=angle;
      }
      if (!valid || sweep > Math.PI/2 + 1e-5 || radius*(1-Math.cos(sweep/2)) < 0.08) continue;
      best={kind:"arc",x:c.x,y:c.y,cx,cy,cw}; bestJ=j;
    }
    if (best) { out.push(best); i=bestJ; }
    else { const p=pts[i+1]!; out.push({kind:"line",x:p.x,y:p.y}); i++; }
  }
  return {...path,segs:out};
}
