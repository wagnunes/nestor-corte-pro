/** Marcação com caneta na CNC: funções puras (sem rede, sem estado). */
import { toSheet } from "../cnc/dxf";
import { instanceCode, pieceLetters } from "../cnc/labels";
import { sheetFileBase, sheetName } from "../cnc/sheet-naming";
import type { NestedSheet, NestingResult, Piece, PlacedPiece } from "../cnc/types";
import { GLYPHS, GLYPH_UNITS_H } from "./font";

export type PenPost = "GENERIC" | "MACH3" | "SYNTEC";

export interface PenMarkingSettings {
  enabled: boolean;
  textHeight: number;
  minTextHeight: number;
  feed: number;
  /** legado: a altura de marcação agora é sempre espessura da chapa − PEN_DEPTH */
  markZ: number;
  safeZ: number;
  /** ferramenta (T) do banco CNC usada como porta-caneta; null = sem troca */
  tool: number | null;
  offsetX: number;
  offsetY: number;
  edgeMargin: number;
  featureClearance: number;
  orientation: "GRAIN" | "LONGEST";
  position: "CENTER" | "BOTTOM_LEFT";
  face: "HIDDEN" | "TOP";
  post: PenPost;
  testStroke: boolean;
  /** null = automático (abaixo/à esquerda da chapa, fora das peças) */
  testX: number | null;
  testY: number | null;
}

export const DEFAULT_PEN_SETTINGS: PenMarkingSettings = {
  enabled: false,
  textHeight: 10,
  minTextHeight: 5,
  feed: 4000,
  markZ: -1.5,
  safeZ: 30,
  tool: null,
  offsetX: 0,
  offsetY: 0,
  edgeMargin: 10,
  featureClearance: 5,
  orientation: "GRAIN",
  position: "CENTER",
  face: "HIDDEN",
  post: "GENERIC",
  testStroke: true,
  testX: null,
  testY: null,
};

/** A ponta da caneta desce 0,1 mm para dentro da chapa (Z zero = mesa). */
export const PEN_DEPTH = 0.1;
export function penZ(sheet: Pick<NestedSheet, "thickness">): number | null {
  return sheet.thickness !== null && sheet.thickness > PEN_DEPTH ? Math.round((sheet.thickness - PEN_DEPTH) * 1000) / 1000 : null;
}

export const RAPID_FEED = 10000;
const CHAR_ADVANCE = 0.7;

export function penSettingsOf(s: Partial<PenMarkingSettings> | undefined): PenMarkingSettings {
  return { ...DEFAULT_PEN_SETTINGS, ...(s ?? {}) };
}

export function validatePenSettings(s: PenMarkingSettings): string[] {
  const e: string[] = [];
  const pos = (v: number, n: string) => { if (!Number.isFinite(v) || !(v > 0)) e.push(`${n} deve ser um número positivo.`); };
  pos(s.textHeight, "Altura do texto");
  pos(s.minTextHeight, "Altura mínima do texto");
  pos(s.feed, "Avanço da caneta");
  if (!Number.isFinite(s.edgeMargin) || s.edgeMargin < 0) e.push("Margem da borda não pode ser negativa.");
  if (!Number.isFinite(s.featureClearance) || s.featureClearance < 0) e.push("Folga de furos/rasgos não pode ser negativa.");
  if (![s.safeZ, s.offsetX, s.offsetY].every(Number.isFinite)) e.push("Z e offsets devem ser números válidos.");
  if (s.tool !== null && !(Number.isInteger(s.tool) && s.tool > 0)) e.push("Ferramenta inválida.");
  if (s.minTextHeight > s.textHeight) e.push("A altura mínima deve ser menor ou igual à altura do texto.");
  return e;
}

/** Código do canto superior direito da etiqueta, em maiúsculas. */
export function getPieceCode(placed: Pick<PlacedPiece, "pieceId" | "copyIndex">, pieces: Piece[] | Map<string, string>): string {
  const letters = pieces instanceof Map ? pieces : pieceLetters(pieces);
  return instanceCode(letters, placed.pieceId, placed.copyIndex).toUpperCase();
}

export interface Pt { x: number; y: number }
export interface TextStrokes {
  /** polilinhas relativas ao centro do texto, já rotacionadas */
  strokes: Pt[][];
  /** caixa ocupada depois da rotação */
  boxW: number;
  boxH: number;
  unsupported: string | null;
}

/** Converte texto em traços de linha única; rotação anti-horária em graus, em torno do centro. */
export function textToStrokes(text: string, height: number, rotationDeg = 0): TextStrokes {
  const t = text.toUpperCase();
  const k = height / GLYPH_UNITS_H;
  const w = t.length * height * CHAR_ADVANCE;
  const bad = [...t].find((c) => !GLYPHS[c]);
  if (bad !== undefined) return { strokes: [], boxW: 0, boxH: 0, unsupported: bad };
  const a = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(a), sin = Math.sin(a);
  const rot = (p: Pt): Pt => {
    const x = p.x - w / 2, y = p.y - height / 2;
    return { x: clean(x * cos - y * sin), y: clean(x * sin + y * cos) };
  };
  const strokes: Pt[][] = [];
  [...t].forEach((c, i) => {
    const ox = i * height * CHAR_ADVANCE + (height * CHAR_ADVANCE - 4 * k) / 2;
    for (const poly of GLYPHS[c]!) strokes.push(poly.map((p) => rot({ x: ox + p.x * k, y: p.y * k })));
  });
  const ac = Math.abs(cos), as = Math.abs(sin);
  return { strokes, boxW: clean(w * ac + height * as), boxH: clean(w * as + height * ac), unsupported: null };
}
const clean = (v: number) => Math.round(v * 1e6) / 1e6;

export interface Rect { x0: number; y0: number; x1: number; y1: number }
export interface PenPieceInput {
  /** retângulo da peça na chapa */
  rect: Rect;
  /** furos/rasgos na chapa */
  obstacles: Rect[];
}
export interface PenPoint { x: number; y: number; height: number; rotation: number; reduced: boolean }
export type PenChoice = { ok: true; point: PenPoint } | { ok: false; reason: string };

/** Escolhe o centro do texto dentro da peça, respeitando margem e folga de furos; reduz a altura até o mínimo. */
export function choosePenPoint(piece: PenPieceInput, text: string, o: PenMarkingSettings): PenChoice {
  const { rect } = piece;
  const pw = rect.x1 - rect.x0, ph = rect.y1 - rect.y0;
  // Veio sempre em Y na chapa: "alinhado ao veio" escreve ao longo de Y (90°).
  const rotation = o.orientation === "GRAIN" ? 90 : pw >= ph ? 0 : 90;
  const minH = Math.min(o.minTextHeight, o.textHeight);
  for (let h = o.textHeight; h >= minH - 1e-9; h = Math.round((h - 1) * 1e6) / 1e6) {
    const s = textToStrokes(text, h, rotation);
    if (s.unsupported !== null) return { ok: false, reason: `caractere não suportado "${s.unsupported}"` };
    const hx = s.boxW / 2, hy = s.boxH / 2;
    const lo = { x: rect.x0 + o.edgeMargin + hx, y: rect.y0 + o.edgeMargin + hy };
    const hi = { x: rect.x1 - o.edgeMargin - hx, y: rect.y1 - o.edgeMargin - hy };
    if (lo.x > hi.x + 1e-9 || lo.y > hi.y + 1e-9) continue;
    const pref = o.position === "CENTER" ? { x: (rect.x0 + rect.x1) / 2, y: (rect.y0 + rect.y1) / 2 } : lo;
    const free = (c: Pt) => piece.obstacles.every((b) =>
      c.x + hx + o.featureClearance <= b.x0 || c.x - hx - o.featureClearance >= b.x1 ||
      c.y + hy + o.featureClearance <= b.y0 || c.y - hy - o.featureClearance >= b.y1);
    const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);
    let best: Pt | null = null, bestD = Infinity;
    const step = 2;
    const nx = Math.floor((hi.x - lo.x) / step), ny = Math.floor((hi.y - lo.y) / step);
    const cands: Pt[] = [{ x: clamp(pref.x, lo.x, hi.x), y: clamp(pref.y, lo.y, hi.y) }];
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) cands.push({ x: lo.x + i * step, y: lo.y + j * step });
    for (const c of cands) {
      if (!free(c)) continue;
      const d = Math.hypot(c.x - pref.x, c.y - pref.y);
      if (d < bestD) { bestD = d; best = c; }
      if (d === 0) break;
    }
    if (best) return { ok: true, point: { x: best.x, y: best.y, height: h, rotation, reduced: h < o.textHeight - 1e-9 } };
  }
  return { ok: false, reason: `texto não cabe na peça nem com ${minH} mm (margem/furos)` };
}

/** Furos e rasgos da peça, em coordenadas da chapa. */
export function pieceObstacles(placed: PlacedPiece, piece: Piece): Rect[] {
  const out: Rect[] = [];
  for (const op of piece.operations) {
    if (op.face === "BOTTOM" || op.x === null || op.y === null) continue;
    if (op.type === "OUTER_CUT" || op.type === "CUT") continue;
    if (op.diameter !== null) {
      const c = toSheet(placed, piece, op.x, op.y), r = op.diameter / 2;
      out.push({ x0: c.x - r, y0: c.y - r, x1: c.x + r, y1: c.y + r });
    } else if (op.width !== null && op.height !== null) {
      const a = toSheet(placed, piece, op.x, op.y), b = toSheet(placed, piece, op.x + op.width, op.y + op.height);
      out.push({ x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) });
    }
  }
  return out;
}

export interface PenMark { instanceId: string; pieceCode: string; code: string; point: PenPoint; strokes: Pt[][] }
export interface PenSheetResult {
  filename: string;
  sheet: NestedSheet;
  text: string;
  marks: PenMark[];
  reduced: PenMark[];
  skipped: { instanceId: string; pieceCode: string; code: string; reason: string }[];
  duplicates: { code: string; pieces: string[] }[];
  minutes: number;
  /** Z da ponta da caneta nesta chapa (espessura − 0,1 mm); null = espessura não informada */
  markZ: number | null;
  /** erro que impede gerar o G-code desta chapa */
  error: string | null;
}

const POSTS: Record<PenPost, { header: (n: string, f: string) => string[]; footer: string[]; comment: (s: string) => string }> = {
  GENERIC: { header: (n, f) => [`(MARCACAO COM CANETA - ${n})`, `(FACE: ${f})`, "G21", "G90", "G17"], footer: ["M30"], comment: (s) => `(${s})` },
  MACH3: { header: (n, f) => [`(MARCACAO COM CANETA - ${n})`, `(FACE: ${f})`, "G21 G90 G17 G40 G49 G80", "G64"], footer: ["M5", "M30"], comment: (s) => `(${s})` },
  SYNTEC: { header: (n, f) => [`; MARCACAO COM CANETA - ${n}`, `; FACE: ${f}`, "G21", "G90", "G17", "G54"], footer: ["M5", "M30"], comment: (s) => `; ${s}` },
};

const f3 = (v: number) => { const s = v.toFixed(3); return s === "-0.000" ? "0.000" : s; };
const asciiName = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[()]/g, "").toUpperCase();

export function generatePenGcode(nesting: NestingResult, pieces: Piece[], o: PenMarkingSettings): PenSheetResult[] {
  const letters = pieceLetters(pieces);
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const post = POSTS[o.post];
  return nesting.sheets.map((sheet) => {
    const marks: PenMark[] = [];
    const skipped: PenSheetResult["skipped"] = [];
    const seen = new Map<string, string[]>();
    for (const placed of sheet.items) {
      const piece = byId.get(placed.pieceId);
      const code = getPieceCode(placed, letters);
      seen.set(code, [...(seen.get(code) ?? []), placed.code]);
      if (!piece) { skipped.push({ instanceId: placed.instanceId, pieceCode: placed.code, code, reason: "peça não encontrada no projeto" }); continue; }
      const rect = { x0: placed.x, y0: placed.y, x1: placed.x + placed.width, y1: placed.y + placed.height };
      const c = choosePenPoint({ rect, obstacles: pieceObstacles(placed, piece) }, code, o);
      if (!c.ok) { skipped.push({ instanceId: placed.instanceId, pieceCode: placed.code, code, reason: c.reason }); continue; }
      const s = textToStrokes(code, c.point.height, c.point.rotation);
      marks.push({ instanceId: placed.instanceId, pieceCode: placed.code, code, point: c.point, strokes: s.strokes.map((pl) => pl.map((p) => ({ x: p.x + c.point.x, y: p.y + c.point.y }))) });
    }
    // Vizinho mais próximo a partir da origem.
    const order: PenMark[] = [];
    const rest = [...marks];
    let cur: Pt = { x: 0, y: 0 };
    while (rest.length) {
      let bi = 0, bd = Infinity;
      rest.forEach((m, i) => { const p = m.strokes[0]?.[0] ?? m.point; const d = Math.hypot(p.x - cur.x, p.y - cur.y); if (d < bd) { bd = d; bi = i; } });
      const m = rest.splice(bi, 1)[0]!;
      order.push(m);
      const last = m.strokes[m.strokes.length - 1];
      cur = last?.[last.length - 1] ?? m.point;
    }

    const markZ = penZ(sheet);
    const error = markZ === null
      ? "Espessura da chapa não informada — não é possível calcular a altura da caneta."
      : !(o.safeZ > markZ) ? `Z seguro (${o.safeZ} mm) deve ficar acima da ponta da caneta (${markZ} mm).` : null;
    const zMark = markZ ?? 0;
    const L: string[] = [...post.header(asciiName(sheetName(sheet)), o.face === "HIDDEN" ? "OCULTA" : "DE CIMA")];
    L.push(post.comment(`PONTA DA CANETA Z${f3(zMark)} = ESPESSURA ${sheet.thickness ?? "?"} - ${PEN_DEPTH} MM`));
    if (o.tool !== null) L.push(`T${o.tool} M6`);
    let pos: Pt = { x: 0, y: 0 };
    let rapid = 0, feedLen = 0;
    const X = (p: Pt) => `X${f3(p.x + o.offsetX)} Y${f3(p.y + o.offsetY)}`;
    L.push(`G0 Z${f3(o.safeZ)}`);
    const drawPoly = (poly: Pt[]) => {
      if (poly.length < 2) return;
      rapid += Math.hypot(poly[0]!.x - pos.x, poly[0]!.y - pos.y) + 2 * (o.safeZ - zMark);
      L.push(`G0 ${X(poly[0]!)}`, `G1 Z${f3(zMark)} F${Math.round(o.feed)}`);
      for (let i = 1; i < poly.length; i++) { feedLen += Math.hypot(poly[i]!.x - poly[i - 1]!.x, poly[i]!.y - poly[i - 1]!.y); L.push(`G1 ${X(poly[i]!)}`); }
      L.push(`G0 Z${f3(o.safeZ)}`);
      pos = poly[poly.length - 1]!;
    };
    if (o.testStroke) {
      const tx = o.testX ?? 5, ty = o.testY ?? Math.max(5, sheet.height - 5);
      L.push(post.comment("TESTE DE CANETA 30 MM"));
      drawPoly([{ x: tx, y: ty }, { x: tx + 30, y: ty }]);
    }
    for (const m of order) {
      L.push(post.comment(`PECA ${asciiName(m.pieceCode)} - ${m.code}`));
      for (const poly of m.strokes) drawPoly(poly);
    }
    L.push(...post.footer);
    const duplicates = [...seen].filter(([, ps]) => ps.length > 1).map(([code, ps]) => ({ code, pieces: ps }));
    return {
      filename: `${sheetFileBase(sheet)}_CANETA.nc`,
      sheet,
      text: error ? "" : L.join("\r\n") + "\r\n",
      markZ,
      error,
      marks: order,
      reduced: order.filter((m) => m.point.reduced),
      skipped,
      duplicates,
      minutes: feedLen / o.feed + rapid / RAPID_FEED,
    };
  });
}
