/**
 * Importação de peças a partir de DXF (R12/ASCII, inclusive arquivos mínimos sem HEADER).
 * Lê POLYLINE/LWPOLYLINE com bulge (código 42 → arco real), LINE, ARC e CIRCLE.
 * Um contorno fechado externo = uma peça; círculos internos = furos passantes.
 * Nada é inventado: espessura/material ausentes ficam null / "NÃO INFORMADO".
 */
import { NOT_INFORMED, type CNCOperation, type Piece } from "./types";

export interface DxfImportOptions {
  /** Camadas do contorno externo (comparação sem maiúsculas). Vazio = qualquer camada. */
  contourLayers: string[];
  /** Espessura manual (mm) usada quando o arquivo e o nome não informam. */
  thickness: number | null;
  /** Material manual; vazio = extraído do nome do arquivo. */
  material: string;
  /** Passo máximo (mm) na discretização dos arcos. */
  arcStep: number;
  /** Move o canto inferior esquerdo da peça para 0,0. */
  normalizeOrigin: boolean;
}

export const DEFAULT_DXF_IMPORT: DxfImportOptions = {
  contourLayers: ["PECAS", "0", "01_CORTE"],
  thickness: null,
  material: "",
  arcStep: 0.5,
  normalizeOrigin: true,
};

type P = { x: number; y: number };
interface Shape { layer: string; pts: P[]; closed: boolean; thickness: number | null }
interface Circle { layer: string; c: P; r: number }

/** Leitura documental de camadas Felder, SEM inferir profundidade de furação
 * ou ferramenta instalada. Exemplo: D%Z#-8%T%R, D%T#1125%Z#-8%R#.
 */
export function inspectFelderDxfDrillLayer(layer:string):{
  rawLayer:string;rawZ:string|null;rawToolCode:string|null;hasRMarker:boolean;
} | null {
  if(!/^D%/i.test(layer))return null;
  const z=layer.match(/(?:^|%)Z#([+-]?\d+(?:[.,]\d+)?)(?=%|$)/i);
  const tool=layer.match(/(?:^|%)T#([^%]+)(?=%|$)/i);
  return {rawLayer:layer,rawZ:z?.[1]??null,rawToolCode:tool?.[1]??null,
    hasRMarker:/(?:^|%)R(?:#(?=%|$)|(?=%|$))/i.test(layer)};
}

const TOL = 0.01;
const near = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y) <= TOL;

/** Pontos do arco de bulge entre a e b (exclui a, inclui b). Bulge > 0 = anti-horário. */
export function bulgePoints(a: P, b: P, bulge: number, step: number): P[] {
  if (Math.abs(bulge) < 1e-9) return [b];
  const chord = Math.hypot(b.x - a.x, b.y - a.y);
  if (chord < 1e-9) return [b];
  const theta = 4 * Math.atan(bulge);
  const r = chord / (2 * Math.sin(Math.abs(theta) / 2));
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const d = Math.sqrt(Math.max(0, r * r - (chord / 2) ** 2));
  // normal à esquerda da corda; o centro fica à esquerda quando bulge>0 e |θ|<π
  const nx = -(b.y - a.y) / chord, ny = (b.x - a.x) / chord;
  const s = (bulge > 0 ? 1 : -1) * (Math.abs(theta) < Math.PI ? 1 : -1);
  const cx = mx + nx * d * s, cy = my + ny * d * s;
  const a0 = Math.atan2(a.y - cy, a.x - cx);
  const n = Math.max(2, Math.ceil((Math.abs(theta) * r) / Math.max(0.05, step)));
  const out: P[] = [];
  for (let i = 1; i < n; i++) {
    const t = a0 + (theta * i) / n;
    out.push({ x: cx + r * Math.cos(t), y: cy + r * Math.sin(t) });
  }
  out.push(b);
  return out;
}

function arcPts(c: P, r: number, startDeg: number, endDeg: number, step: number): P[] {
  let sweep = endDeg - startDeg;
  while (sweep <= 0) sweep += 360;
  const rad = (sweep * Math.PI) / 180;
  const n = Math.max(2, Math.ceil((rad * r) / Math.max(0.05, step)));
  const out: P[] = [];
  for (let i = 0; i <= n; i++) {
    const t = ((startDeg * Math.PI) / 180) + (rad * i) / n;
    out.push({ x: c.x + r * Math.cos(t), y: c.y + r * Math.sin(t) });
  }
  return out;
}

function readPairs(text: string) {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const pairs: { code: number; value: string }[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i]);
    if (Number.isFinite(code)) pairs.push({ code, value: lines[i + 1] ?? "" });
  }
  return pairs;
}

/** Lê as entidades geométricas do DXF já convertendo arcos em pontos. */
export function readDxfShapes(text: string, step: number): { shapes: Shape[]; circles: Circle[]; warnings: string[] } {
  const pairs = readPairs(text);
  const shapes: Shape[] = [];
  const circles: Circle[] = [];
  const warnings: string[] = [];
  let inEnt = false;
  let i = 0;
  const unsupported = new Set<string>();
  while (i < pairs.length) {
    const { code, value } = pairs[i]!;
    if (code === 2 && value === "ENTITIES") { inEnt = true; i++; continue; }
    if (code === 0 && value === "ENDSEC") { inEnt = false; i++; continue; }
    if (!inEnt || code !== 0) { i++; continue; }
    const type = value;
    // coleta grupos da entidade até o próximo código 0
    const grab = (from: number) => {
      const g: { code: number; value: string }[] = [];
      let j = from;
      while (j < pairs.length && pairs[j]!.code !== 0) g.push(pairs[j++]!);
      return { g, next: j };
    };
    const head = grab(i + 1);
    const get = (c: number) => head.g.find((x) => x.code === c)?.value;
    const layer = get(8) ?? "0";
    if (type === "POLYLINE") {
      const closed = (Number(get(70) ?? 0) & 1) === 1;
      const th = get(39) !== undefined ? Number(get(39)) : null;
      const verts: { p: P; b: number }[] = [];
      let j = head.next;
      while (j < pairs.length && pairs[j]!.code === 0 && pairs[j]!.value === "VERTEX") {
        const v = grab(j + 1);
        const vg = (c: number) => v.g.find((x) => x.code === c)?.value;
        verts.push({ p: { x: Number(vg(10)), y: Number(vg(20)) }, b: Number(vg(42) ?? 0) });
        j = v.next;
      }
      if (j < pairs.length && pairs[j]!.value === "SEQEND") j = grab(j + 1).next;
      shapes.push({ layer, closed, thickness: Number.isFinite(th) ? th : null, pts: expand(verts, closed, step) });
      i = j;
      continue;
    }
    if (type === "LWPOLYLINE") {
      const closed = (Number(get(70) ?? 0) & 1) === 1;
      const th = get(39) !== undefined ? Number(get(39)) : null;
      const verts: { p: P; b: number }[] = [];
      for (const x of head.g) {
        if (x.code === 10) verts.push({ p: { x: Number(x.value), y: NaN }, b: 0 });
        else if (x.code === 20 && verts.length) verts[verts.length - 1]!.p.y = Number(x.value);
        else if (x.code === 42 && verts.length) verts[verts.length - 1]!.b = Number(x.value);
      }
      shapes.push({ layer, closed, thickness: Number.isFinite(th) ? th : null, pts: expand(verts, closed, step) });
    } else if (type === "LINE") {
      shapes.push({ layer, closed: false, thickness: null, pts: [{ x: Number(get(10)), y: Number(get(20)) }, { x: Number(get(11)), y: Number(get(21)) }] });
    } else if (type === "ARC") {
      shapes.push({ layer, closed: false, thickness: null, pts: arcPts({ x: Number(get(10)), y: Number(get(20)) }, Number(get(40)), Number(get(50)), Number(get(51)), step) });
    } else if (type === "CIRCLE") {
      circles.push({ layer, c: { x: Number(get(10)), y: Number(get(20)) }, r: Number(get(40)) });
    } else if (!["SEQEND", "VERTEX", "EOF", "SECTION"].includes(type)) unsupported.add(type);
    i = head.next;
  }
  if (unsupported.size) warnings.push(`Entidades ignoradas: ${[...unsupported].join(", ")}.`);
  return { shapes: joinOpen(shapes, warnings), circles, warnings };
}

function expand(verts: { p: P; b: number }[], closed: boolean, step: number): P[] {
  const v = verts.filter((x) => Number.isFinite(x.p.x) && Number.isFinite(x.p.y));
  if (!v.length) return [];
  const out: P[] = [v[0]!.p];
  const n = closed ? v.length : v.length - 1;
  for (let k = 0; k < n; k++) {
    const a = v[k]!, b = v[(k + 1) % v.length]!;
    out.push(...bulgePoints(a.p, b.p, a.b, step));
  }
  if (closed && out.length > 1 && near(out[0]!, out[out.length - 1]!)) out.pop();
  return out;
}

/** Junta linhas/arcos soltos da mesma camada em contornos fechados (tolerância 0,01 mm). */
function joinOpen(shapes: Shape[], warnings: string[]): Shape[] {
  const done = shapes.filter((s) => s.closed || (s.pts.length > 2 && near(s.pts[0]!, s.pts[s.pts.length - 1]!)));
  for (const s of done) if (!s.closed) { s.closed = true; s.pts.pop(); }
  const open = shapes.filter((s) => !done.includes(s));
  while (open.length) {
    const cur = open.shift()!;
    let pts = [...cur.pts];
    let grew = true;
    while (grew && !near(pts[0]!, pts[pts.length - 1]!)) {
      grew = false;
      for (let k = 0; k < open.length; k++) {
        const o = open[k]!;
        if (o.layer !== cur.layer) continue;
        const end = pts[pts.length - 1]!;
        if (near(end, o.pts[0]!)) pts = [...pts, ...o.pts.slice(1)];
        else if (near(end, o.pts[o.pts.length - 1]!)) pts = [...pts, ...[...o.pts].reverse().slice(1)];
        else continue;
        open.splice(k, 1); grew = true; break;
      }
    }
    if (pts.length > 2 && near(pts[0]!, pts[pts.length - 1]!)) {
      pts.pop();
      done.push({ ...cur, pts, closed: true });
    } else warnings.push(`Contorno aberto na camada ${cur.layer} ignorado (extremidades não se encontram).`);
  }
  return done;
}

const area = (p: P[]) => p.reduce((s, a, k) => { const b = p[(k + 1) % p.length]!; return s + a.x * b.y - b.x * a.y; }, 0) / 2;
const inside = (pt: P, poly: P[]) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!, b = poly[j]!;
    if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
};

/** Material e espessura a partir do nome, ex.: "Cores_Branco_Tx_15mm_Corte_1.dxf" → Branco Tx, 15. */
export function infoFromFileName(name: string): { material: string | null; thickness: number | null } {
  const base = name.replace(/\.[^.]+$/, "");
  const m = base.match(/^(.*?)[_\s-]*(\d+(?:[.,]\d+)?)\s*mm/i);
  if (!m) return { material: null, thickness: null };
  const mat = m[1]!.replace(/^cores[_\s-]*/i, "").replace(/[_]+/g, " ").trim();
  return { material: mat || null, thickness: Number(m[2]!.replace(",", ".")) };
}

export interface DxfImportResult { pieces: Piece[]; warnings: string[] }

export function parseDxfPieces(text: string, fileName: string, opts: DxfImportOptions = DEFAULT_DXF_IMPORT): DxfImportResult {
  const { shapes, circles, warnings } = readDxfShapes(text, opts.arcStep);
  const layers = opts.contourLayers.map((l) => l.trim().toUpperCase()).filter(Boolean);
  const okLayer = (l: string) => !layers.length || layers.includes(l.toUpperCase());
  const closed = shapes.filter((s) => s.closed && s.pts.length >= 3);
  // externos: não contidos em outro contorno fechado
  const outers = closed.filter((s) => okLayer(s.layer) && !closed.some((o) => o !== s && Math.abs(area(o.pts)) > Math.abs(area(s.pts)) && inside(s.pts[0]!, o.pts)));
  if (!outers.length) throw new Error(`${fileName}: nenhum contorno fechado nas camadas ${layers.join(", ") || "(todas)"}.`);
  const fromName = infoFromFileName(fileName);
  const base = fileName.replace(/\.[^.]+$/, "");
  const notedDrillLayers=new Set<string>();
  const pieces: Piece[] = outers.map((s, idx) => {
    const fileTh = s.thickness && s.thickness > 0 ? s.thickness : null;
    const thickness = fileTh ?? fromName.thickness ?? opts.thickness;
    if (fileTh && fromName.thickness && Math.abs(fileTh - fromName.thickness) > 0.01)
      warnings.push(`${fileName}: espessura do arquivo (${fileTh} mm) difere do nome (${fromName.thickness} mm) — usado ${fileTh} mm.`);
    let pts = area(s.pts) < 0 ? [...s.pts].reverse() : s.pts; // anti-horário
    const minX = Math.min(...pts.map((p) => p.x)), minY = Math.min(...pts.map((p) => p.y));
    const maxX = Math.max(...pts.map((p) => p.x)), maxY = Math.max(...pts.map((p) => p.y));
    const dx = opts.normalizeOrigin ? minX : 0, dy = opts.normalizeOrigin ? minY : 0;
    pts = pts.map((p) => ({ x: +(p.x - dx).toFixed(4), y: +(p.y - dy).toFixed(4) }));
    const id = `dxf-${base}-${idx + 1}`;
    const ops: CNCOperation[] = circles
      .filter((c) => inside(c.c, s.pts))
      .map((c, k) => {
        const layerData=inspectFelderDxfDrillLayer(c.layer);
        if(layerData&&!notedDrillLayers.has(c.layer)){
          notedDrillLayers.add(c.layer);
          warnings.push(`${fileName}: camada Felder "${c.layer}" identificada; Z/T documentados, sem interpretar profundidade/ ferramenta nem converter Ø4 em Ø3 automaticamente.`);
        }
        return {
          id: `${id}-f${k + 1}`, pieceId:id,
          // Z# da camada não comprova furo passante nem cego.
          type:layerData?"HOLE" as const:"THROUGH_HOLE" as const,
          x:c.c.x-dx,y:c.c.y-dy,width:null,height:null,diameter:c.r*2,
          depth:layerData?null:thickness,angle:null,
          face:layerData?"unknown" as const:"TOP" as const,tool:null,
          metadata:{source:"DXF",layer:c.layer,
            ...(layerData?{
              format4DxfLayerZRaw:layerData.rawZ,
              format4DxfLayerToolCode:layerData.rawToolCode,
              format4DxfLayerRMarker:layerData.hasRMarker,
              format4DxfLayerUnverified:true,
            }:{}),
          },
        };
      });
    const inner = closed.filter((o) => o !== s && inside(o.pts[0]!, s.pts));
    if (inner.length) warnings.push(`${fileName}: ${inner.length} contorno(s) interno(s) não importado(s) como recorte — confira a peça.`);
    const isRect = pts.length === 4 && Math.abs(Math.abs(area(pts)) - (maxX - minX) * (maxY - minY)) < 0.5;
    return {
      id, code: outers.length === 1 ? base : `${base}-${idx + 1}`, name: base,
      material: opts.material.trim() || fromName.material || NOT_INFORMED,
      thickness, width: +(maxX - minX).toFixed(4), height: +(maxY - minY).toFixed(4), quantity: 1,
      grainDirection: "unknown", rotationLocked: false,
      edgeBanding: { top: false, bottom: false, left: false, right: false },
      face: "TOP", operations: ops, contour: isRect ? null : pts,
      origin: { file: fileName, line: null, jsonPath: null },
    };
  });
  return { pieces, warnings };
}
