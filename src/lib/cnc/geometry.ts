/**
 * geometryService — camada de geometria computacional, independente da interface.
 * Sem arredondamento interno; arredondar apenas na apresentação.
 */

export interface Point {
  x: number;
  y: number;
}

export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

export interface Polyline {
  kind: "polyline";
  points: Point[];
  closed: boolean;
}

export interface Circle {
  kind: "circle";
  center: Point;
  radius: number;
}

export interface Arc {
  kind: "arc";
  center: Point;
  radius: number;
  startAngle: number;
  endAngle: number;
}

export type Geometry = Polyline | Circle | Arc;

export const EPS = 1e-6;

export function createRectangle(x: number, y: number, w: number, h: number): Polyline {
  return {
    kind: "polyline",
    closed: true,
    points: [
      { x, y },
      { x: x + w, y },
      { x: x + w, y: y + h },
      { x, y: y + h },
    ],
  };
}

export function createCircle(cx: number, cy: number, diameter: number): Circle {
  return { kind: "circle", center: { x: cx, y: cy }, radius: diameter / 2 };
}

export function createArc(
  cx: number,
  cy: number,
  radius: number,
  startAngle: number,
  endAngle: number,
): Arc {
  return { kind: "arc", center: { x: cx, y: cy }, radius, startAngle, endAngle };
}

export function createPolyline(points: Point[], closed = false): Polyline {
  return { kind: "polyline", points, closed };
}

/** Rasgo: retângulo com extremidades semicirculares, representado por polyline + arcos. */
export function createSlot(
  x: number,
  y: number,
  w: number,
  h: number,
  radius?: number,
): Geometry[] {
  const r = radius ?? Math.min(w, h) / 2;
  if (r <= EPS) return [createRectangle(x, y, w, h)];
  if (w >= h) {
    const cy = y + h / 2;
    return [
      createPolyline([
        { x: x + r, y },
        { x: x + w - r, y },
      ]),
      createArc(x + w - r, cy, r, -90, 90),
      createPolyline([
        { x: x + w - r, y: y + h },
        { x: x + r, y: y + h },
      ]),
      createArc(x + r, cy, r, 90, 270),
    ];
  }
  const cx = x + w / 2;
  return [
    createPolyline([
      { x, y: y + r },
      { x, y: y + h - r },
    ]),
    createArc(cx, y + h - r, r, 180, 0),
    createPolyline([
      { x: x + w, y: y + h - r },
      { x: x + w, y: y + r },
    ]),
    createArc(cx, y + r, r, 0, 180),
  ];
}

export function createPocket(x: number, y: number, w: number, h: number): Polyline {
  return createRectangle(x, y, w, h);
}

export function createContour(w: number, h: number): Polyline {
  return createRectangle(0, 0, w, h);
}

export function translateGeometry(g: Geometry, dx: number, dy: number): Geometry {
  if (g.kind === "polyline")
    return { ...g, points: g.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) };
  return { ...g, center: { x: g.center.x + dx, y: g.center.y + dy } };
}

export function rotateGeometry(g: Geometry, degrees: number, about: Point = { x: 0, y: 0 }): Geometry {
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rot = (p: Point): Point => {
    const dx = p.x - about.x;
    const dy = p.y - about.y;
    return { x: about.x + dx * cos - dy * sin, y: about.y + dx * sin + dy * cos };
  };
  if (g.kind === "polyline") return { ...g, points: g.points.map(rot) };
  if (g.kind === "circle") return { ...g, center: rot(g.center) };
  return { ...g, center: rot(g.center), startAngle: g.startAngle + degrees, endAngle: g.endAngle + degrees };
}

/** Offset simples para retângulos/polylines convexas em relação ao centroide. */
export function offsetGeometry(g: Geometry, delta: number): Geometry {
  if (g.kind !== "polyline") return { ...g, radius: Math.max(g.radius + delta, EPS) };
  const c = centroid(g.points);
  return {
    ...g,
    points: g.points.map((p) => {
      const dx = p.x - c.x;
      const dy = p.y - c.y;
      const len = Math.hypot(dx, dy) || 1;
      return { x: p.x + (dx / len) * delta, y: p.y + (dy / len) * delta };
    }),
  };
}

export function centroid(points: Point[]): Point {
  const sum = points.reduce((a, p) => ({ x: a.x + p.x, y: a.y + p.y }), { x: 0, y: 0 });
  return { x: sum.x / points.length, y: sum.y / points.length };
}

export function calculateBoundingBox(geometries: Geometry[]): BoundingBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const g of geometries) {
    if (g.kind === "polyline") {
      for (const p of g.points) {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
      }
    } else {
      minX = Math.min(minX, g.center.x - g.radius);
      minY = Math.min(minY, g.center.y - g.radius);
      maxX = Math.max(maxX, g.center.x + g.radius);
      maxY = Math.max(maxY, g.center.y + g.radius);
    }
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

export function calculateArea(g: Geometry): number {
  if (g.kind === "circle") return Math.PI * g.radius * g.radius;
  if (g.kind === "arc") return 0;
  const pts = g.points;
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p1 = pts[i]!;
    const p2 = pts[(i + 1) % pts.length]!;
    a += p1.x * p2.y - p2.x * p1.y;
  }
  return Math.abs(a) / 2;
}

export function calculatePerimeter(g: Geometry): number {
  if (g.kind === "circle") return 2 * Math.PI * g.radius;
  if (g.kind === "arc") {
    const sweep = Math.abs(g.endAngle - g.startAngle);
    return (sweep * Math.PI) / 180 * g.radius;
  }
  let per = 0;
  const n = g.closed ? g.points.length : g.points.length - 1;
  for (let i = 0; i < n; i++) {
    const p1 = g.points[i]!;
    const p2 = g.points[(i + 1) % g.points.length]!;
    per += Math.hypot(p2.x - p1.x, p2.y - p1.y);
  }
  return per;
}

export function checkClosedPolyline(g: Polyline): boolean {
  if (g.points.length < 3) return false;
  if (g.closed) return true;
  const first = g.points[0]!;
  const last = g.points[g.points.length - 1]!;
  return Math.hypot(first.x - last.x, first.y - last.y) < EPS;
}

function segmentsIntersect(a1: Point, a2: Point, b1: Point, b2: Point): boolean {
  const d = (p: Point, q: Point, r: Point) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = d(b1, b2, a1);
  const d2 = d(b1, b2, a2);
  const d3 = d(a1, a2, b1);
  const d4 = d(a1, a2, b2);
  return ((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) &&
    ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS));
}

export function hasSelfIntersection(g: Polyline): boolean {
  const pts = g.points;
  const n = g.closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (Math.abs(i - j) <= 1) continue;
      if (g.closed && i === 0 && j === n - 1) continue;
      if (
        segmentsIntersect(
          pts[i]!,
          pts[(i + 1) % pts.length]!,
          pts[j]!,
          pts[(j + 1) % pts.length]!,
        )
      )
        return true;
    }
  }
  return false;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Colisão AABB com folga (gap). */
export function checkCollision(a: Rect, b: Rect, gap = 0): boolean {
  return (
    a.x < b.x + b.width + gap - EPS &&
    a.x + a.width + gap > b.x + EPS &&
    a.y < b.y + b.height + gap - EPS &&
    a.y + a.height + gap > b.y + EPS
  );
}

export function rectContains(outer: Rect, inner: Rect, tolerance = EPS): boolean {
  return (
    inner.x >= outer.x - tolerance &&
    inner.y >= outer.y - tolerance &&
    inner.x + inner.width <= outer.x + outer.width + tolerance &&
    inner.y + inner.height <= outer.y + outer.height + tolerance
  );
}

export function round(value: number, precision = 2): number {
  const f = 10 ** precision;
  return Math.round(value * f) / f;
}

export function fmt(value: number | null, precision = 2): string {
  if (value === null || Number.isNaN(value)) return "—";
  return round(value, precision).toFixed(precision).replace(".", ",");
}

/* ---------------------------------------------------------------------------
 * Contornos (usinagem de contorno)
 *
 * Polígonos de contorno viajam junto da operação em metadata.points, no
 * formato "x,y x,y ..." (mm, coordenadas locais da peça). Assim o modelo de
 * operação continua plano/serializável e o contorno real acompanha a peça.
 * ------------------------------------------------------------------------- */

export function encodePoints(points: Point[], precision = 4): string {
  return points.map((p) => `${round(p.x, precision)},${round(p.y, precision)}`).join(" ");
}

export function decodePoints(raw: unknown): Point[] {
  if (typeof raw !== "string" || !raw.trim()) return [];
  const out: Point[] = [];
  for (const token of raw.trim().split(/\s+/)) {
    const [a, b] = token.split(",");
    const x = Number(a);
    const y = Number(b);
    if (Number.isFinite(x) && Number.isFinite(y)) out.push({ x, y });
  }
  return out;
}

/** true quando o polígono é (dentro da tolerância) o próprio retângulo w × h. */
export function isRectangularContour(points: Point[], w: number, h: number, tolerance = 0.5): boolean {
  if (points.length < 3 || points.length > 5) return false;
  const pts = points.length === 5 &&
    Math.abs(points[0]!.x - points[4]!.x) <= tolerance &&
    Math.abs(points[0]!.y - points[4]!.y) <= tolerance
    ? points.slice(0, 4)
    : points;
  if (pts.length !== 4) return false;
  const corners = [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h },
  ];
  return corners.every((c) => pts.some((p) => Math.abs(p.x - c.x) <= tolerance && Math.abs(p.y - c.y) <= tolerance));
}

/* ---------------------------------------------------------------------------
 * Curvas suaves de contorno
 *
 * O .rhex (SMART/Gabster) marca vértices de curva com Curve/IsCurve/Arc ou com
 * um fator de abaulamento (Bulge). Aqui esses trechos são convertidos em
 * polilinhas densas (curvas suaves) para que o plano de corte, a etiqueta e o
 * DXF mostrem o perfil real, e não cantos retos.
 *
 * Regras:
 *  - Bulge numérico → arco circular exato entre os dois vértices (DXF/DWG).
 *  - Vértice marcado como curva sem bulge → spline Catmull-Rom passando por
 *    todos os vértices do trecho (curva suave, sem inventar geometria nova:
 *    a curva sempre passa pelos pontos declarados no arquivo).
 *  - Trecho sem marcação nenhuma → segmento reto, inalterado.
 * ------------------------------------------------------------------------- */

export interface ContourVertex extends Point {
  /** vértice/trecho marcado como curva no arquivo de origem */
  curve?: boolean;
  /** marca explicitamente o segmento deste vértice até o próximo */
  curveToNext?: boolean;
  /** vértice encerra uma curva e inicia outra (marcador Curve=false do SMART) */
  arcBreak?: boolean;
  /** fator de abaulamento (tan(ângulo/4)) do trecho que chega neste vértice */
  bulge?: number | null;
}

/** Nº de segmentos de uma curva, proporcional ao tamanho (mín. 6, máx. 64). */
function segmentsFor(length: number, maxSag = 0.2): number {
  const n = Math.ceil(length / Math.max(0.5, maxSag * 8));
  return Math.min(64, Math.max(6, n));
}

/** Pontos internos (excluindo extremos) do arco de bulge entre p0 e p1. */
export function bulgeArcPoints(p0: Point, p1: Point, bulge: number, maxSag = 0.2): Point[] {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const chord = Math.hypot(dx, dy);
  if (!Number.isFinite(bulge) || Math.abs(bulge) < 1e-9 || chord < 1e-9) return [];
  const theta = 4 * Math.atan(bulge);
  const radius = chord / (2 * Math.sin(Math.abs(theta) / 2));
  if (!Number.isFinite(radius)) return [];
  const mid = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
  const h = Math.sqrt(Math.max(0, radius * radius - (chord / 2) * (chord / 2)));
  const sign = theta > 0 ? 1 : -1;
  const nx = -dy / chord;
  const ny = dx / chord;
  const cw = Math.abs(theta) > Math.PI ? -1 : 1;
  const center = { x: mid.x - sign * cw * nx * h, y: mid.y - sign * cw * ny * h };
  const a0 = Math.atan2(p0.y - center.y, p0.x - center.x);
  const n = segmentsFor(Math.abs(theta) * radius, maxSag);
  const out: Point[] = [];
  for (let i = 1; i < n; i++) {
    const a = a0 + (theta * i) / n;
    out.push({ x: center.x + radius * Math.cos(a), y: center.y + radius * Math.sin(a) });
  }
  return out;
}

/** Pontos internos de um trecho Catmull-Rom entre p1 e p2 (p0/p3 = vizinhos). */
export function catmullRomPoints(p0: Point, p1: Point, p2: Point, p3: Point, maxSag = 0.2): Point[] {
  const n = segmentsFor(Math.hypot(p2.x - p1.x, p2.y - p1.y), maxSag);
  const out: Point[] = [];
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const t2 = t * t;
    const t3 = t2 * t;
    const b0 = -0.5 * t3 + t2 - 0.5 * t;
    const b1 = 1.5 * t3 - 2.5 * t2 + 1;
    const b2 = -1.5 * t3 + 2 * t2 + 0.5 * t;
    const b3 = 0.5 * t3 - 0.5 * t2;
    const x = p0.x * b0 + p1.x * b1 + p2.x * b2 + p3.x * b3;
    const y = p0.y * b0 + p1.y * b1 + p2.y * b2 + p3.y * b3;
    // Contornos CNC não podem ganhar laços/ondulações que não existiam nos
    // vértices de origem. Limitar à envolvente dos controles preserva a forma.
    out.push({
      x: Math.min(Math.max(x, Math.min(p0.x, p1.x, p2.x, p3.x)), Math.max(p0.x, p1.x, p2.x, p3.x)),
      y: Math.min(Math.max(y, Math.min(p0.y, p1.y, p2.y, p3.y)), Math.max(p0.y, p1.y, p2.y, p3.y)),
    });
  }
  return out;
}

/**
 * Reconstrói um arco circular que passa por três pontos declarados no arquivo.
 * O SMART normalmente grava início, um ou mais pontos sobre o arco e fim — não
 * pontos de controle de uma spline. Retorna null quando os pontos são colineares
 * ou quando os pontos intermediários não pertencem ao mesmo círculo.
 */
export function circularArcThroughPoints(points: Point[], maxSag = 0.2): Point[] | null {
  if (points.length < 3) return null;
  const a = points[0]!;
  const m = points[Math.floor(points.length / 2)]!;
  const b = points[points.length - 1]!;
  const d = 2 * (a.x * (m.y - b.y) + m.x * (b.y - a.y) + b.x * (a.y - m.y));
  if (Math.abs(d) < EPS) return null;

  const aa = a.x * a.x + a.y * a.y;
  const mm = m.x * m.x + m.y * m.y;
  const bb = b.x * b.x + b.y * b.y;
  const center = {
    x: (aa * (m.y - b.y) + mm * (b.y - a.y) + bb * (a.y - m.y)) / d,
    y: (aa * (b.x - m.x) + mm * (a.x - b.x) + bb * (m.x - a.x)) / d,
  };
  const radius = Math.hypot(a.x - center.x, a.y - center.y);
  if (!Number.isFinite(radius) || radius < EPS) return null;

  // Rejeita ajuste circular quando os vértices não são amostras do mesmo arco.
  const radialTolerance = Math.max(0.25, radius * 0.002);
  if (points.some((p) => Math.abs(Math.hypot(p.x - center.x, p.y - center.y) - radius) > radialTolerance)) return null;

  const normalize = (angle: number) => {
    const turn = Math.PI * 2;
    return ((angle % turn) + turn) % turn;
  };
  const start = normalize(Math.atan2(a.y - center.y, a.x - center.x));
  const middle = normalize(Math.atan2(m.y - center.y, m.x - center.x));
  const end = normalize(Math.atan2(b.y - center.y, b.x - center.x));
  const ccwSweep = normalize(end - start);
  const middleSweep = normalize(middle - start);
  const sweep = middleSweep <= ccwSweep + 1e-9 ? ccwSweep : ccwSweep - Math.PI * 2;
  const n = segmentsFor(Math.abs(sweep) * radius, maxSag);
  const out: Point[] = [];
  for (let i = 1; i < n; i++) {
    const angle = start + (sweep * i) / n;
    out.push({ x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) });
  }
  return out;
}

/**
 * Converte vértices (com marcação de curva) em polígono denso e suave.
 * Retorna os pontos na ordem original, sem repetir o primeiro no fim.
 */
export function smoothContour(vertices: ContourVertex[], closed = true, maxSag = 0.2): Point[] {
  const n = vertices.length;
  if (n < 3) return vertices.map((v) => ({ x: v.x, y: v.y }));
  const at = (i: number) => vertices[((i % n) + n) % n]!;
  const out: Point[] = [];
  const lastIndex = closed ? n - 1 : n - 2;
  for (let i = 0; i <= lastIndex; i++) {
    const a = at(i);
    const b = at(i + 1);
    out.push({ x: a.x, y: a.y });
    const bulge = typeof b.bulge === "number" ? b.bulge : typeof a.bulge === "number" ? a.bulge : null;
    if (bulge !== null && Math.abs(bulge) > 1e-9) {
      out.push(...bulgeArcPoints(a, b, bulge, maxSag));
    } else {
      const curved = a.curveToNext ?? (a.curve === true || b.curve === true);
      if (!curved) continue;
      // No formato SMART, uma sequência Curve=true contém amostras do arco
      // original. Reconstruímos um único círculo pelo início/meio/fim em vez de
      // interpretar essas amostras como controles Catmull-Rom (que cria ondas).
      const run: Point[] = [{ x: a.x, y: a.y }];
      let endIndex = i;
      while (endIndex <= lastIndex) {
        const current = at(endIndex);
        const following = at(endIndex + 1);
        const isCurved = current.curveToNext ?? (current.curve === true || following.curve === true);
        if (!isCurved || typeof current.bulge === "number" || typeof following.bulge === "number") break;
        run.push({ x: following.x, y: following.y });
        endIndex += 1;
        if (following.arcBreak === true) break;
      }
      const circular = circularArcThroughPoints(run, maxSag);
      if (circular) {
        out.push(...circular);
        i = endIndex - 1;
        continue;
      }
      // Nos arquivos SMART, vértices coincidentes com Curve false/true separam
      // retas e curvas. Nas pontas de cada trecho curvo, repetir o extremo evita
      // que a tangente de uma reta vizinha deforme ou crie uma ondulação.
      const previous = at(i - 1);
      const next = at(i + 1);
      const p0 = previous.curveToNext === true ? previous : a;
      const p3 = next.curveToNext === true ? at(i + 2) : b;
      out.push(...catmullRomPoints(p0, a, b, p3, maxSag));
    }
  }
  if (!closed) out.push({ x: at(n - 1).x, y: at(n - 1).y });
  return out;
}
