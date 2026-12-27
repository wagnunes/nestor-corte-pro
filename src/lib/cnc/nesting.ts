import { compactCommonLines } from "./common-line";
/**
 * nestingService — nesting por MaxRects (Best Short Side Fit) com suporte a
 * veio, rotação restrita, margem e GAP. Arquitetura preparada para substituição
 * por algoritmo industrial (interface NestingInput/NestingResult estável).
 */
import { checkCollision, type Point, type Rect } from "./geometry";
import { assignSheetMaterialIndexes } from "./sheet-naming";
import type { NestedSheet, NestingResult, Piece, PlacedPiece, ProjectSettings, Rotation } from "./types";
import { detectOffcuts, offcutKey, type Offcut } from "./offcuts";
import type { SheetOrigin } from "./coordinates";
import { gapForSheet, specForThickness } from "./import-sheet";
import { actualArea, cutoutContours, orthogonalStrips, outerContour, shapesClear, shapeWithinSheet } from "./nesting-shapes";
import { permittedGrainRotations } from "./material-grain";
import { grainGroupsOf, grainGroupErrors } from "./grain-groups";
import { calculateNestingAreaBounds } from "./nesting-lower-bound";
import { smallPieceEdgeSetback, squeezeSheetTowardsOrigin } from "./nesting-squeeze";
import { isRhexVBitBevel, VBIT_EDGE_CLEARANCE } from "./rhex-vbit-bevel";

interface Instance {
  pieceId: string;
  code: string;
  copyIndex: number;
  width: number;
  height: number;
  allowRotation: boolean;
  baseRotation: Rotation;
  /** Bloco de peças do mesmo tamanho, enfileiradas em X com GAP (agrupamento). */
  members?: Instance[];
  /** Bloco de continuidade de veio; somente suas peças são posicionadas. */
  grainGroupId?: string;
}

function allowedRotations(p: Piece, settings: ProjectSettings): Rotation[] {
  return permittedGrainRotations(p, settings);
}

export function nextAllowedRotation(current: Rotation, piece: Piece, settings: ProjectSettings): Rotation {
  const rots = allowedRotations(piece, settings);
  if (rots.length < 2) return current;
  const index = rots.indexOf(current);
  return rots[(index + 1 + rots.length) % rots.length]!;
}

function expandInstances(pieces: Piece[], settings: ProjectSettings): { list: Instance[]; skipped: NestingResult["unplaced"] } {
  const list: Instance[] = [];
  const skipped: NestingResult["unplaced"] = [];
  for (const p of pieces) {
    if (p.width === null || p.height === null || p.width <= 0 || p.height <= 0) {
      skipped.push({ pieceId: p.id, code: p.code, reason: "Dimensão inválida ou não informada" });
      continue;
    }
    const rots = allowedRotations(p, settings);
    if (!rots.length) {
      skipped.push({ pieceId: p.id, code: p.code, reason: "Veio COMP incompatível com rotação bloqueada" });
      continue;
    }
    const baseRotation = rots[0]!;
    const swap = baseRotation === 90 || baseRotation === 270;
    for (let i = 0; i < Math.max(1, Math.floor(p.quantity)); i++)
      list.push({
        pieceId: p.id,
        code: p.code,
        copyIndex: i + 1,
        width: swap ? p.height : p.width,
        height: swap ? p.width : p.height,
        allowRotation: rots.includes(((baseRotation + 90) % 360) as Rotation),
        baseRotation,
      });
  }
  return { list, skipped };
}

class MaxRectsSheet {
  physical = false;
  free: Rect[];
  placed: PlacedPiece[] = [];

  constructor(
    private readonly usable: Rect,
    private readonly gap: number,
  ) {
    this.free = [{ ...usable }];
  }

  private score(inst: Instance, rotated: boolean, f: Rect) {
    const w = (rotated ? inst.height : inst.width) + this.gap;
    const h = (rotated ? inst.width : inst.height) + this.gap;
    if (w > f.width + 1e-9 || h > f.height + 1e-9) return null;
    const leftoverH = Math.abs(f.width - w);
    const leftoverV = Math.abs(f.height - h);
    return { short: Math.min(leftoverH, leftoverV), long: Math.max(leftoverH, leftoverV) };
  }

  tryPlace(inst: Instance, enhanced = false, maxEdgePenalty = Infinity): PlacedPiece | null {
    if (enhanced) {
      let best: { x: number; y: number; rotated: boolean; key: number[] } | null = null;
      for (const f of this.free) for (const rotated of inst.allowRotation ? [false, true] : [false]) {
        const w = rotated ? inst.height : inst.width, h = rotated ? inst.width : inst.height;
        for (const p of placementCandidates(f, this.usable, w, h, this.gap)) {
          const risk = smallEdgePenalty(p.x, p.y, w, h, this.usable, this.gap);
          if (risk > maxEdgePenalty) continue;
          const fit = [Math.min(Math.abs(f.width - w - this.gap), Math.abs(f.height - h - this.gap)),
            Math.max(Math.abs(f.width - w - this.gap), Math.abs(f.height - h - this.gap))];
          const key = [risk, smallClusterPenalty(p.x, p.y, w, h, this.placed, this.gap),
            ...fit, sizeGradedGravity(p.x, p.y, w, h, this.usable), p.y, p.x];
          if (!best || lex(key, best.key) < 0) best = { ...p, rotated, key };
        }
      }
      return best ? this.placeAt(inst, best.x, best.y, best.rotated) : null;
    }
    let best: { f: Rect; rotated: boolean; short: number; long: number } | null = null;
    for (const f of this.free) {
      for (const rotated of inst.allowRotation ? [false, true] : [false]) {
        const s = this.score(inst, rotated, f);
        if (!s) continue;
        if (!best || s.short < best.short - 1e-9 || (Math.abs(s.short - best.short) < 1e-9 && s.long < best.long)) {
          best = { f, rotated, ...s };
        }
      }
    }
    if (!best) return null;
    const w = best.rotated ? inst.height : inst.width;
    const h = best.rotated ? inst.width : inst.height;
    const rect: Rect = { x: best.f.x, y: best.f.y, width: w, height: h };
    // Verificação explícita de colisão (integridade, não confia só no MaxRects)
    for (const p of this.placed) {
      if (checkCollision(rect, { x: p.x, y: p.y, width: p.width, height: p.height }, this.gap * 0.999)) return null;
    }
    const placed: PlacedPiece = {
      instanceId: `${inst.pieceId}#${inst.copyIndex}`,
      pieceId: inst.pieceId,
      code: inst.code,
      x: rect.x,
      y: rect.y,
      rotation: ((inst.baseRotation + (best.rotated ? 90 : 0)) % 360) as Rotation,
      width: w,
      height: h,
      copyIndex: inst.copyIndex,
    };
    this.placed.push(placed);
    this.split({ x: rect.x, y: rect.y, width: w + this.gap, height: h + this.gap });
    return placed;
  }

  private split(used: Rect) {
    const next: Rect[] = [];
    for (const f of this.free) {
      if (!intersects(f, used)) {
        next.push(f);
        continue;
      }
      if (used.x > f.x) next.push({ x: f.x, y: f.y, width: used.x - f.x, height: f.height });
      const rightX = used.x + used.width;
      if (rightX < f.x + f.width) next.push({ x: rightX, y: f.y, width: f.x + f.width - rightX, height: f.height });
      if (used.y > f.y) next.push({ x: f.x, y: f.y, width: f.width, height: used.y - f.y });
      const topY = used.y + used.height;
      if (topY < f.y + f.height) next.push({ x: f.x, y: topY, width: f.width, height: f.y + f.height - topY });
    }
    this.free = prune(next.filter((r) => r.width > 1e-6 && r.height > 1e-6));
  }

  get usableArea() {
    return this.usable.width * this.usable.height;
  }

  /** Comprimento de aresta compartilhada com as bordas da área útil e com peças vizinhas. */
  contact(x: number, y: number, w: number, h: number): number {
    const u = this.usable, g = this.gap, e = 1e-4;
    let s = 0;
    if (Math.abs(x - u.x) < e) s += h;
    if (Math.abs(x + w - (u.x + u.width)) < e || Math.abs(x + w + g - (u.x + u.width)) < e) s += h;
    if (Math.abs(y - u.y) < e) s += w;
    if (Math.abs(y + h - (u.y + u.height)) < e || Math.abs(y + h + g - (u.y + u.height)) < e) s += w;
    for (const p of this.placed) {
      if (Math.abs(x - (p.x + p.width + g)) < e || Math.abs(x + w + g - p.x) < e) {
        const o = Math.min(y + h, p.y + p.height) - Math.max(y, p.y);
        if (o > 0) s += o;
      }
      if (Math.abs(y - (p.y + p.height + g)) < e || Math.abs(y + h + g - p.y) < e) {
        const o = Math.min(x + w, p.x + p.width) - Math.max(x, p.x);
        if (o > 0) s += o;
      }
    }
    return s;
  }

  /** Coloca a instância num ponto exato (já orientada), com checagem explícita de colisão. */
  placeAt(inst: Instance, x: number, y: number, rotated: boolean): PlacedPiece | null {
    const w = rotated ? inst.height : inst.width;
    const h = rotated ? inst.width : inst.height;
    const rect: Rect = { x, y, width: w, height: h };
    if (x < this.usable.x - 1e-6 || y < this.usable.y - 1e-6 ||
        x + w > this.usable.x + this.usable.width + 1e-6 || y + h > this.usable.y + this.usable.height + 1e-6) return null;
    for (const p of this.placed) {
      if (checkCollision(rect, { x: p.x, y: p.y, width: p.width, height: p.height }, this.gap * 0.999)) return null;
    }
    const placed: PlacedPiece = {
      instanceId: `${inst.pieceId}#${inst.copyIndex}`,
      pieceId: inst.pieceId,
      code: inst.code,
      x, y,
      rotation: ((inst.baseRotation + (rotated ? 90 : 0)) % 360) as Rotation,
      width: w,
      height: h,
      copyIndex: inst.copyIndex,
    };
    this.placed.push(placed);
    this.split({ x, y, width: w + this.gap, height: h + this.gap });
    return placed;
  }
}

function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function contains(a: Rect, b: Rect): boolean {
  return a.x <= b.x && a.y <= b.y && a.x + a.width >= b.x + b.width && a.y + a.height >= b.y + b.height;
}

function prune(rects: Rect[]): Rect[] {
  const out: Rect[] = [];
  for (let i = 0; i < rects.length; i++) {
    let redundant = false;
    for (let j = 0; j < rects.length; j++) {
      if (i !== j && contains(rects[j]!, rects[i]!) && !(i < j && contains(rects[i]!, rects[j]!))) {
        redundant = true;
        break;
      }
    }
    if (!redundant) out.push(rects[i]!);
  }
  return out;
}

/** Superproteção de vácuo: peças pequenas (área < 0,1 m² ou lado < 120 mm)
 * evitam encostar nas bordas úteis da chapa, onde a vedação é mais fraca.
 * Retorna quantas bordas a posição toca (0 para peças grandes). */
export const SMALL_PIECE_AREA_MM2 = 100_000;
export const SMALL_PIECE_MIN_SIDE_MM = 120;
export function isSmallPiece(w: number, h: number): boolean {
  return w * h < SMALL_PIECE_AREA_MM2 || Math.min(w, h) < SMALL_PIECE_MIN_SIDE_MM;
}
export function smallEdgePenalty(x: number, y: number, w: number, h: number, usable: Rect, gap: number, groupedSmall = false): number {
  if (!groupedSmall && !isSmallPiece(w, h)) return 0;
  const tol = Math.max(1, gap) + 1e-6;
  let n = 0;
  if (x - usable.x < tol) n++;
  if (y - usable.y < tol) n++;
  if (usable.x + usable.width - (x + w) < tol) n++;
  if (usable.y + usable.height - (y + h) < tol) n++;
  return n;
}

/** Locais admissíveis nos quatro cantos do retângulo livre. Um pequeno
 * recuo das bordas é avaliado para peças pequenas, sem relaxar o GAP. */
export function placementCandidates(f: Rect, usable: Rect, w: number, h: number, gap: number, groupedSmall = false): { x: number; y: number }[] {
  const right = f.x + f.width, top = f.y + f.height;
  const maxX = right - w - (Math.abs(right - usable.x - usable.width) < 1e-6 ? 0 : gap);
  const maxY = top - h - (Math.abs(top - usable.y - usable.height) < 1e-6 ? 0 : gap);
  if (maxX < f.x - 1e-6 || maxY < f.y - 1e-6) return [];
  const xs = [f.x, Math.max(f.x, maxX)], ys = [f.y, Math.max(f.y, maxY)];
  if (groupedSmall || isSmallPiece(w, h)) {
    const protection = smallPieceEdgeSetback(gap);
    if (Math.abs(f.x - usable.x) < 1e-6 && f.x + protection <= maxX + 1e-6) xs.push(f.x + protection);
    if (Math.abs(right - usable.x - usable.width) < 1e-6 && maxX - protection >= f.x - 1e-6) xs.push(maxX - protection);
    if (Math.abs(f.y - usable.y) < 1e-6 && f.y + protection <= maxY + 1e-6) ys.push(f.y + protection);
    if (Math.abs(top - usable.y - usable.height) < 1e-6 && maxY - protection >= f.y - 1e-6) ys.push(maxY - protection);
  }
  const seen = new Set<string>(), result: { x: number; y: number }[] = [];
  for (const y of ys) for (const x of xs) {
    const key = `${Math.round(x * 1000)}:${Math.round(y * 1000)}`;
    if (!seen.has(key)) { result.push({ x, y }); seen.add(key); }
  }
  return result;
}

/** Critério de compactação, não certificação da fixação CNC. */
function smallClusterPenalty(x: number, y: number, w: number, h: number, placed: PlacedPiece[], gap: number): number {
  if (!isSmallPiece(w, h)) return 0;
  const small = placed.filter((p) => isSmallPiece(p.width, p.height));
  if (!small.length) return 0;
  for (const p of small) {
    const ox = Math.max(0, Math.min(x + w, p.x + p.width) - Math.max(x, p.x));
    const oy = Math.max(0, Math.min(y + h, p.y + p.height) - Math.max(y, p.y));
    const dx = Math.min(Math.abs(x + w - p.x), Math.abs(p.x + p.width - x));
    const dy = Math.min(Math.abs(y + h - p.y), Math.abs(p.y + p.height - y));
    if ((dx <= gap + 1 && oy >= Math.min(h, p.height) * 0.25) ||
        (dy <= gap + 1 && ox >= Math.min(w, p.width) * 0.25)) return 0;
  }
  return 1;
}

/** Atração ao centro proporcional ao tamanho: quanto menor a peça, mais ela
 * troca a gravidade de canto pela distância ao centro da chapa; peças grandes
 * (≥ 15% da área útil) mantêm a gravidade e se distribuem pelas bordas. */
export function sizeGradedGravity(x: number, y: number, w: number, h: number, usable: Rect): number {
  const frac = Math.min(1, (w * h) / Math.max(1, usable.width * usable.height * 0.15));
  const cx = (x + w / 2 - (usable.x + usable.width / 2)) / Math.max(1, usable.width / 2);
  const cy = (y + h / 2 - (usable.y + usable.height / 2)) / Math.max(1, usable.height / 2);
  return frac * originGravity(x, y, usable) + (1 - frac) * Math.hypot(cx, cy);
}

function originGravity(x: number, y: number, usable: Rect): number {
  const dx = Math.max(0, x - usable.x) / Math.max(1, usable.width);
  const dy = Math.max(0, y - usable.y) / Math.max(1, usable.height);
  return 1.4 * dy + 0.6 * dx;
}

/** Barras finas: favorece contato lateral com barras paralelas existentes.
 * Não muda orientação permitida pelo veio nem interfere na checagem de colisões. */
function stripAlignment(s: MaxRectsSheet, x: number, y: number, w: number, h: number, gap: number): number {
  const thin = Math.min(w, h), long = Math.max(w, h);
  if (long < thin * 2.8 || thin > 450) return 0;
  let affinity = 0;
  for (const p of s.placed) {
    const pt = Math.min(p.width, p.height), pl = Math.max(p.width, p.height);
    if (pl < pt * 2.8 || (w >= h) !== (p.width >= p.height)) continue;
    const parallelOverlap = w >= h
      ? Math.max(0, Math.min(x + w, p.x + p.width) - Math.max(x, p.x))
      : Math.max(0, Math.min(y + h, p.y + p.height) - Math.max(y, p.y));
    const sideDistance = w >= h
      ? Math.min(Math.abs(y - (p.y + p.height + gap)), Math.abs(p.y - (y + h + gap)))
      : Math.min(Math.abs(x - (p.x + p.width + gap)), Math.abs(p.x - (x + w + gap)));
    if (sideDistance < 0.01) affinity += parallelOverlap / Math.max(1, long);
  }
  return Math.min(2, affinity);
}

type Heuristic = "BSSF" | "BLSF" | "BAF" | "BL";
type OrderedHeuristic = Heuristic | "CP";

/**
 * Empacotamento que respeita a ordem da fila: cada peça, na ordem dada, vai
 * para a melhor posição livre. Assim ordens diferentes geram layouts
 * diferentes e a busca local realmente explora alternativas. "CP" maximiza a
 * aresta de contato com bordas/peças vizinhas (blocos contínuos, sem ilhas).
 * Peças que não cabem ficam em `remaining` para a próxima chapa.
 */
function packSheetOrdered(
  remaining: Instance[], usable: Rect, gap: number, h: OrderedHeuristic,
  enhanced = false, physicalUsable = usable,
): MaxRectsSheet {
  const s = new MaxRectsSheet(usable, gap);
  const rest: Instance[] = [];
  for (const inst of remaining) {
    let best: { x: number; y: number; rotated: boolean; key: number[] } | null = null;
    for (const rotated of inst.allowRotation ? [false, true] : [false]) {
      const pw = rotated ? inst.height : inst.width;
      const ph = rotated ? inst.width : inst.height;
      const w = pw + gap;
      const hh = ph + gap;
      for (const f of s.free) {
        const fitsW = w <= f.width + 1e-9 || (pw <= f.width + 1e-9 && Math.abs(f.x + f.width - (usable.x + usable.width)) < 1e-6);
        const fitsH = hh <= f.height + 1e-9 || (ph <= f.height + 1e-9 && Math.abs(f.y + f.height - (usable.y + usable.height)) < 1e-6);
        if (!enhanced && (!fitsW || !fitsH)) continue;
        const groupedSmall = !!inst.members?.some((m) => isSmallPiece(m.width, m.height));
        const coords = enhanced ? placementCandidates(f, usable, pw, ph, gap, groupedSmall) : [{ x: f.x, y: f.y }];
        const fit = scoreFor(h === "CP" ? "BSSF" : h, f, w, hh);
        for (const { x, y } of coords) {
          const gravity = sizeGradedGravity(x, y, pw, ph, usable);
          const align = stripAlignment(s, x, y, pw, ph, gap);
          const risk = smallEdgePenalty(x, y, pw, ph, physicalUsable, gap, enhanced && groupedSmall);
          const key = enhanced
            ? [risk, smallClusterPenalty(x, y, pw, ph, s.placed, gap),
              h === "CP" ? -s.contact(x, y, pw, ph) : fit[0]!, ...fit,
              gravity - Math.min(0.22, align * 0.11), y, x]
            : [risk, gravity - Math.min(0.22, align * 0.11),
              h === "CP" ? -s.contact(x, y, pw, ph) : fit[0]!, ...fit, y, x];
          if (!best || lex(key, best.key) < 0) best = { x, y, rotated, key };
        }
      }
    }
    if (!best || !s.placeAt(inst, best.x, best.y, best.rotated)) rest.push(inst);
  }
  remaining.length = 0;
  remaining.push(...rest);
  return s;
}

function scoreFor(h: Heuristic, f: Rect, w: number, h2: number) {
  const leftoverH = f.width - w;
  const leftoverV = f.height - h2;
  const short = Math.min(leftoverH, leftoverV);
  const long = Math.max(leftoverH, leftoverV);
  switch (h) {
    case "BSSF":
      return [short, long];
    case "BLSF":
      return [long, short];
    case "BAF":
      return [f.width * f.height - w * h2, short];
    case "BL":
      return [f.y + h2, f.x];
  }
}

/**
 * Empacota uma chapa por "melhor encaixe global": em cada passo avalia todas as
 * combinações (peça restante × retângulo livre × rotação) e escolhe a melhor,
 * o que aproveita muito mais a chapa do que o First-Fit-Decreasing simples.
 */
function packSheet(remaining: Instance[], usable: Rect, gap: number, h: Heuristic, enhanced = false): MaxRectsSheet {
  const s = new MaxRectsSheet(usable, gap);
  for (;;) {
    let best: { idx: number; rotated: boolean; x: number; y: number; key: number[] } | null = null;
    for (let i = 0; i < remaining.length; i++) {
      const inst = remaining[i]!;
      for (const rotated of inst.allowRotation ? [false, true] : [false]) {
        const w = (rotated ? inst.height : inst.width) + gap;
        const hh = (rotated ? inst.width : inst.height) + gap;
        for (const f of s.free) {
          if (!enhanced && (w > f.width + 1e-9 || hh > f.height + 1e-9)) continue;
          const pw = w - gap, ph = hh - gap;
          const groupedSmall = !!inst.members?.some((m) => isSmallPiece(m.width, m.height));
        const coords = enhanced ? placementCandidates(f, usable, pw, ph, gap, groupedSmall) : [{ x: f.x, y: f.y }];
          for (const { x, y } of coords) {
            const risk = smallEdgePenalty(x, y, pw, ph, usable, gap, enhanced && groupedSmall);
            const gravity = sizeGradedGravity(x, y, pw, ph, usable) - Math.min(0.22, stripAlignment(s, x, y, pw, ph, gap) * 0.11);
            const key = enhanced
              ? [risk, smallClusterPenalty(x, y, pw, ph, s.placed, gap), ...scoreFor(h, f, w, hh), gravity, y, x]
              : [risk, gravity, ...scoreFor(h, f, w, hh), y, x];
            if (!best || lex(key, best.key) < 0) best = { idx: i, rotated, x, y, key };
          }
        }
      }
    }
    if (!best) break;
    const inst = remaining[best.idx]!;
    const placedInst: Instance = best.rotated
      ? { ...inst, width: inst.height, height: inst.width, allowRotation: false }
      : { ...inst, allowRotation: false };
    const placed = s.placeAt(placedInst, best.x, best.y, false);
    if (!placed) break;
    if (best.rotated) {
      placed.rotation = ((inst.baseRotation + 90) % 360) as Rotation;
      placed.width = placedInst.width;
      placed.height = placedInst.height;
    }
    remaining.splice(best.idx, 1);
  }
  return s;
}

function lex(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (Math.abs(d) > 1e-9) return d;
  }
  return 0;
}

type Sorter = (a: Instance, b: Instance) => number;

const SORTERS: Sorter[] = [
  (a, b) => b.width * b.height - a.width * a.height,
  (a, b) => Math.max(b.width, b.height) - Math.max(a.width, a.height),
  (a, b) => b.height - a.height || b.width - a.width,
  (a, b) => b.width - a.width || b.height - a.height,
  (a, b) => b.width + b.height - (a.width + a.height),
  // Ordena primeiro réguas/travessas esguias de dimensão semelhante,
  // permitindo encaixá-las em faixas paralelas antes de fragmentar a chapa.
  (a, b) => {
    const slender = (v: Instance) => Math.max(v.width, v.height) / Math.max(1, Math.min(v.width, v.height)) >= 2.8;
    const sa = slender(a), sb = slender(b);
    if (sa !== sb) return sa ? -1 : 1;
    if (sa) return Math.min(a.width, a.height) - Math.min(b.width, b.height)
      || Math.max(b.width, b.height) - Math.max(a.width, a.height);
    return b.width * b.height - a.width * a.height;
  },
];

const HEURISTICS: Heuristic[] = ["BSSF", "BLSF", "BAF", "BL"];

/** Chave de agrupamento: peças de espessuras (ou materiais) diferentes nunca dividem a mesma chapa. */
function groupKey(p: Piece, settings: ProjectSettings): string {
  const th = p.thickness ?? settings.sheet.thickness;
  const mat = (p.material || settings.sheet.material || "").trim().toUpperCase();
  return `${th === null ? "NA" : th.toFixed(2)}|${mat}`;
}

/** Chave de tamanho: mesma largura × altura (0,1 mm) e mesma regra de rotação. */
export function sizeKey(i: { width: number; height: number; allowRotation: boolean }): string {
  const r = (n: number) => Math.round(n * 10);
  const [a, b] = i.allowRotation ? [Math.min(i.width, i.height), Math.max(i.width, i.height)] : [i.width, i.height];
  return `${r(a)}x${r(b)}|${i.allowRotation ? "R" : "F"}`;
}

/** Junta cópias do mesmo tamanho em blocos (fileira em X com GAP) que cabem na área útil. */
function makeSizeBlocks(list: Instance[], usable: Rect, gap: number): Instance[] {
  const buckets = new Map<string, Instance[]>();
  for (const it of list) {
    const k = `${Math.round(it.width * 10)}x${Math.round(it.height * 10)}|${it.allowRotation ? "R" : "F"}|${it.baseRotation}`;
    const arr = buckets.get(k);
    if (arr) arr.push(it); else buckets.set(k, [it]);
  }
  const out: Instance[] = [];
  let seq = 0;
  for (const arr of buckets.values()) {
    const w = arr[0]!.width, h = arr[0]!.height;
    const fitsX = (k: number) => k * w + (k - 1) * gap <= usable.width + 1e-9 && h <= usable.height + 1e-9;
    const fitsY = (k: number) => arr[0]!.allowRotation && h <= usable.width + 1e-9 && k * w + (k - 1) * gap <= usable.height + 1e-9;
    let kmax = 1;
    while (kmax < arr.length && (fitsX(kmax + 1) || fitsY(kmax + 1))) kmax++;
    if (arr.length < 2 || kmax < 2) { out.push(...arr); continue; }
    for (let i = 0; i < arr.length; i += kmax) {
      const members = arr.slice(i, i + kmax);
      if (members.length === 1) { out.push(members[0]!); continue; }
      const k = members.length;
      out.push({ ...members[0]!, copyIndex: -(++seq), width: k * w + (k - 1) * gap, height: h,
        allowRotation: members[0]!.allowRotation && !fitsX(k) ? true : members[0]!.allowRotation, members });
    }
  }
  return out;
}

/** Junta os painéis de um mesmo veio num único retângulo de posicionamento.
 * O vão entre peças permanece exatamente o GAP do material; é o lugar por
 * onde a fresa separará as frentes. O bloco não gira 90° nem se fragmenta.
 */
function makeGrainBlocks(list: Instance[], pieces: Piece[], gap: number): Instance[] {
  const groups = grainGroupsOf(pieces).filter((g) => g.pieces.length >= 2);
  if (!groups.length) return list;
  const used = new Set<string>();
  const blocks: Instance[] = [];
  let seq = 0;
  for (const group of groups) {
    const members = group.pieces.map((p) => list.find((i) => i.pieceId === p.id && i.copyIndex === 1));
    if (members.some((m) => !m)) continue; // verificação defensiva; lista inválida já foi bloqueada
    const present = members as Instance[];
    for (const m of present) used.add(m.pieceId);
    blocks.push({
      ...present[0]!,
      copyIndex: -(++seq),
      width: present.reduce((sum, m) => sum + m.width, 0) + (present.length - 1) * gap,
      height: Math.max(...present.map((m) => m.height)),
      allowRotation: false,
      grainGroupId: group.id,
      members: present,
    });
  }
  return [...blocks, ...list.filter((item) => !used.has(item.pieceId))];
}

/** Desfaz um bloco posicionado: membros lado a lado (ou empilhados se o bloco girou 90°). */
function explodeBlock(p: PlacedPiece, block: Instance | undefined, gap: number): PlacedPiece[] {
  if (!block?.members) return [p];
  if (block.grainGroupId) {
    let offsetX = p.x;
    return block.members.map((member): PlacedPiece => {
      const item = {
        instanceId: `${member.pieceId}#${member.copyIndex}`,
        pieceId: member.pieceId, code: member.code, copyIndex: member.copyIndex,
        rotation: member.baseRotation, x: offsetX, y: p.y,
        width: member.width, height: member.height,
      };
      offsetX += member.width + gap;
      return item;
    });
  }
  const rotated = p.rotation !== block.baseRotation;
  const mw = block.members[0]!.width, mh = block.members[0]!.height;
  return block.members.map((m, k) => ({
    instanceId: `${m.pieceId}#${m.copyIndex}`, pieceId: m.pieceId, code: m.code, copyIndex: m.copyIndex,
    rotation: p.rotation,
    x: rotated ? p.x : p.x + k * (mw + gap),
    y: rotated ? p.y + k * (mw + gap) : p.y,
    width: rotated ? mh : mw,
    height: rotated ? mw : mh,
  }));
}

/** Reorienta o resultado físico do encaixe, mantendo o modelo em origem inferior esquerda.
 * Inverter a posição dos retângulos não inverte a geometria local da peça: somente
 * a rotação de 180° (quando permitida) altera furos, recortes e contornos locais.
 */
function orientSheetItems(items: PlacedPiece[], width: number, height: number, origin: SheetOrigin, byId: Map<string, Piece>, settings: ProjectSettings): PlacedPiece[] {
  if (origin === "bl") return items;
  return items.map((item) => {
    const piece = byId.get(item.pieceId);
    const opposite = ((item.rotation + 180) % 360) as Rotation;
    const canRotate = origin === "tr" && piece && !piece.grainGroup && allowedRotations(piece, settings).includes(opposite);
    return {
      ...item,
      x: origin === "br" || origin === "tr" ? width - item.x - item.width : item.x,
      y: origin === "tl" || origin === "tr" ? height - item.y - item.height : item.y,
      rotation: canRotate ? opposite : item.rotation,
    };
  });
}

/** O espelhamento da origem não pode inverter a ordem registrada das frentes.
 * Após orientar o plano, restaura a sequência da esquerda para a direita.
 */
function preserveGrainOrder(items: PlacedPiece[], pieces: Piece[], origin: SheetOrigin, gap: number): PlacedPiece[] {
  if (origin !== "br" && origin !== "tr") return items;
  const groups = grainGroupsOf(pieces);
  if (!groups.length) return items;
  const next = new Map(items.map((p) => [p.pieceId, p]));
  for (const group of groups) {
    const present = group.pieces.map((p) => next.get(p.id));
    if (present.some((p) => !p)) continue;
    let x = Math.min(...(present as PlacedPiece[]).map((p) => p.x));
    for (const member of present as PlacedPiece[]) {
      next.set(member.pieceId, { ...member, x });
      x += member.width + gap;
    }
  }
  return items.map((item) => next.get(item.pieceId) ?? item);
}

function contourVertices(rings: Point[][]) {
  return rings.flatMap((ring) => {
    // Arcos discretizados podem ter centenas de vértices; use uma amostra por anel.
    const step = Math.max(1, Math.ceil(ring.length / 32));
    return ring.filter((_, index) => index % step === 0);
  });
}

/** Alinha vértices das duas peças já na orientação de encaixe, com folga nos dois sentidos. */
function contourCandidates(
  fixedAxes: { x: Set<number>; y: Set<number> },
  movingVertices: Point[],
  usable: Rect,
  { width, height }: Pick<PlacedPiece, "width" | "height">,
  origin: SheetOrigin,
  gap: number,
) {
  const right = origin === "br" || origin === "tr";
  const top = origin === "tl" || origin === "tr";
  const grid = Math.max(30, Math.min(width, height) / 3);
  const axisCandidates = (axis: "x" | "y", size: number, limit: number, reverse: boolean) => {
    const min = usable[axis];
    const max = min + limit - size;
    if (max < min - 1e-6) return [];
    const exact = new Set<number>([min, max]);
    const insideContacts = new Set<number>();
    const moving = new Set([0, size, ...movingVertices.map((point) => point[axis])]);
    const fixed = fixedAxes[axis];
    for (const vertex of fixed) {
      for (const local of moving) {
        const contact = vertex - local;
        for (const offset of [-gap, 0, gap]) {
          const value = Math.round((contact + offset) * 1000) / 1000;
          if (value >= min && value <= max) {
            exact.add(value);
            if (local > 0 && local < size && offset !== 0) insideContacts.add(value);
          }
        }
      }
    }
    const sort = (a: number, b: number) => reverse ? b - a : a - b;
    const aligned = [...exact].sort(sort);
    // Limita a busca em contornos densos, com amostras distribuídas por toda a chapa.
    const maxProbes = 80;
    if (aligned.length > maxProbes) {
      const sample = (values: number[], count: number) => {
        if (values.length <= count) return values;
        return Array.from({ length: count }, (_, i) => values[Math.round(i * (values.length - 1) / (count - 1))]!);
      };
      const contacts = sample([...insideContacts].sort(sort), 24);
      return [...new Set([...sample(aligned, maxProbes - contacts.length), ...contacts])].sort(sort);
    }
    if (fixed.size && aligned.length < 40) {
      const stride = grid * Math.max(1, Math.ceil((max - min) / grid / (40 - aligned.length)));
      for (let value = min + stride; value < max; value += stride) exact.add(value);
    }
    return [...exact].sort(sort);
  };
  return { orderedX: axisCandidates("x", width, usable.width, right), orderedY: axisCandidates("y", height, usable.height, top) };
}

function fillByContour(remaining: Instance[], placed: PlacedPiece[], usable: Rect, settings: ProjectSettings, byId: Map<string, Piece>, origin: SheetOrigin, deadline = Date.now() + 4000, preferContacts = false): PlacedPiece[] {
  const out = [...placed];
  const fixedAxes = { x: new Set<number>(), y: new Set<number>() };
  const fixedStrips = new Map<string, Rect[]>();
  const rememberVertices = (piece: Piece, item: PlacedPiece) => {
    const outline = outerContour(piece, item);
    const cutouts = cutoutContours(piece, item, settings);
    const strips = cutouts.length ? null : orthogonalStrips(outline);
    if (strips) fixedStrips.set(item.instanceId, strips);
    for (const { x, y } of contourVertices([outline, ...cutouts])) {
      fixedAxes.x.add(x);
      fixedAxes.y.add(y);
    }
  };
  for (const item of placed) {
    const piece = byId.get(item.pieceId);
    if (piece) rememberVertices(piece, item);
  }
  const gap = settings.sheet.gap;
  for (let i = 0; i < remaining.length && out.length <= 120 && Date.now() < deadline;) {
    const inst = remaining[i];
    if (!inst) break;
    const piece = byId.get(inst.pieceId);
    if (!piece) { i++; continue; }
    let found: PlacedPiece | null = null;
    let foundKey: number[] | null = null;
    // Todas as rotações permitidas (0/90/180/270 sem veio; 0/180 com veio):
    // 180°/270° são essenciais para encaixar peças em L umas nas outras.
    const rots = allowedRotations(piece, settings);
    const ordered = origin === "tr" && !piece.rotationLocked ? [...rots].sort((a, b) => ((a + 180) % 360) - ((b + 180) % 360)) : rots;
    for (const rotation of ordered) {
      if (Date.now() >= deadline) break;
      const turn = (rotation - inst.baseRotation) % 180 !== 0;
      const w = turn ? inst.height : inst.width, h = turn ? inst.width : inst.height;
      const prototype: PlacedPiece = {
        instanceId: `${inst.pieceId}#${inst.copyIndex}`, pieceId: inst.pieceId, code: inst.code,
        x: 0, y: 0, width: w, height: h, rotation, copyIndex: inst.copyIndex,
      };
      const outline = outerContour(piece, prototype);
      const cutouts = cutoutContours(piece, prototype, settings);
      const strips = cutouts.length ? null : orthogonalStrips(outline);
      const movingVertices = contourVertices([outline, ...cutouts]);
      const { orderedX, orderedY } = contourCandidates(fixedAxes, movingVertices, usable, prototype, origin, gap);
      let hit: PlacedPiece | null = null;
      let hitKey: number[] | undefined;
      let validRows = 0;
      const existingArea = preferContacts ? sheetFootprintArea(out) : 0;
      for (const y of orderedY) {
        if (Date.now() >= deadline) break;
        for (const x of orderedX) {
          const candidate = { ...prototype, x, y };
          if (outline.every((p) => p.x + x >= usable.x - 0.001 && p.x + x <= usable.x + usable.width + 0.001 &&
              p.y + y >= usable.y - 0.001 && p.y + y <= usable.y + usable.height + 0.001) &&
              out.every((other) => {
                // Caixas afastadas pelo GAP já garantem folga: evita o teste caro de contorno.
                if (!checkCollision(candidate, other, gap)) return true;
                const fixed = fixedStrips.get(other.instanceId);
                if (strips && fixed && strips.some((strip) => fixed.some((f) =>
                  checkCollision({ ...strip, x: strip.x + x, y: strip.y + y }, f, Math.max(0, gap - 0.001)),
                ))) return false;
                const p = byId.get(other.pieceId);
                return p ? shapesClear(candidate, piece, other, p, settings, gap) : false;
              })) {
            const key = preferContacts
              ? [smallEdgePenalty(x, y, w, h, usable, gap), sheetFootprintArea([...out, candidate]) - existingArea]
              : [];
            if (!hitKey || lex(key, hitKey) < 0) { hit = candidate; hitKey = key; }
            validRows++;
            break;
          }
        }
        if ((!preferContacts && hit) || validRows >= 4) break;
      }
      if (hit) {
        // Bottom-left relativo ao ponto zero: menor Y, depois menor X.
        const ky = origin === "tl" || origin === "tr" ? -(hit.y + h) : hit.y;
        const kx = origin === "br" || origin === "tr" ? -(hit.x + w) : hit.x;
        const key = [...(hitKey ?? []), ky, kx];
        if (!foundKey || lex(key, foundKey) < 0) { found = hit; foundKey = key; }
      }
    }
    if (found) {
      out.push(found);
      rememberVertices(piece, found);
      remaining.splice(i, 1);
    } else i++;
  }
  return out;
}

export interface NestingOptions {
  /** Busca local adicional após as 20 combinações (mais aproveitamento). */
  advanced?: boolean;
  /** Tempo máximo total da busca avançada (ms). */
  timeLimitMs?: number;
  /** Permite comparação de regressão com a busca por contorno anterior. */
  contourMultiStart?: boolean;
}

/** PRNG determinístico: o mesmo lote gera sempre o mesmo resultado. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Mantém uma chapa encaixada por contorno se o restante couber no limite do plano atual. */
function packContourRemainder(
  pieces: Instance[],
  maxSheets: number,
  usable: Rect,
  gap: number,
  areaOf: (pieceId: string) => number,
  deadline: number,
): MaxRectsSheet[] | null {
  const heuristics: OrderedHeuristic[] = ["CP", ...HEURISTICS];
  const random = mulberry32(49172);
  let best: { order: Instance[]; key: number[]; heuristic: OrderedHeuristic } | undefined;
  let order = pieces;
  let withoutImprovement = 0;
  const initialTrials = 2 * SORTERS.length * heuristics.length;
  for (let attempt = 0; attempt < 2400 && Date.now() < deadline; attempt++) {
    const initial = attempt < initialTrials;
    const h = initial || !best || random() < 0.15 ? heuristics[attempt % heuristics.length]! : best.heuristic;
    const current = initial ? [...pieces].sort(SORTERS[Math.floor(attempt / heuristics.length) % SORTERS.length]!) : [...order];
    if (!initial) {
      const i = Math.floor(random() * current.length), j = Math.floor(random() * current.length);
      [current[i], current[j]] = [current[j]!, current[i]!];
    }
    const remaining = [...current];
    const sheets: MaxRectsSheet[] = [];
    while (remaining.length && sheets.length <= maxSheets + 1) {
      const packed = attempt % 2 === 0 || h === "CP"
        ? packSheetOrdered(remaining, usable, gap, h, attempt % 3 === 0)
        : packSheet(remaining, usable, gap, h, attempt % 3 === 0);
      if (!packed.placed.length) break;
      sheets.push(packed);
    }
    if (!remaining.length && sheets.length <= maxSheets) return sheets;
    const lastArea = sheets.at(-1)?.placed.reduce((sum, item) => sum + areaOf(item.pieceId), 0) ?? 0;
    const key = [remaining.length, sheets.length, lastArea];
    if (!best || lex(key, best.key) < 0) {
      best = { order: current, key, heuristic: h };
      order = best.order;
      withoutImprovement = 0;
    } else if (++withoutImprovement > 220) {
      order = [...pieces].sort(SORTERS[Math.floor(random() * SORTERS.length)]!);
      withoutImprovement = 0;
    }
  }
  return null;
}

export function areaWeightedUtilization(sheets: readonly Pick<NestedSheet, "usedArea" | "usableArea">[]): number {
  const usable = sheets.reduce((sum, sheet) => sum + sheet.usableArea, 0);
  return usable > 0 ? 100 * sheets.reduce((sum, sheet) => sum + sheet.usedArea, 0) / usable : 0;
}

function planKey(sheets: NestedSheet[], pieces: ReadonlyMap<string, Piece>, settings: ProjectSettings): number[] {
  const areas = detectOffcuts(sheets, settings.sheet, { pieces, settings }).map((r) => r.width * r.height);
  const margin = settings.sheet.margin;
  let edgeRisk = 0, placed = 0, purchased = 0;
  for (const sheet of sheets) {
    const usable = { x: margin, y: margin, width: sheet.width - 2 * margin, height: sheet.height - 2 * margin };
    const gap = gapForSheet(settings.sheet, sheet.thickness);
    placed += sheet.items.length;
    if (!sheet.offcutId) purchased++;
    for (const p of sheet.items) edgeRisk += smallEdgePenalty(p.x, p.y, p.width, p.height, usable, gap);
  }
  return [-placed, purchased, edgeRisk, -Math.max(0, ...areas), -areas.reduce((n, a) => n + a, 0)];
}

export function compareNestingPlans(a: NestingResult, b: NestingResult, pieces: Piece[], settings: ProjectSettings): number {
  const byId = new Map(pieces.map((piece) => [piece.id, piece]));
  return lex(planKey(a.sheets, byId, settings), planKey(b.sheets, byId, settings));
}

export function runNesting(
  pieces: Piece[],
  settings: ProjectSettings,
  onProgress?: (pct: number) => void,
  offcuts: Offcut[] = [],
  options: NestingOptions = {},
): NestingResult {
  // Grupos inválidos NUNCA são posicionados parcialmente. Mantêm os códigos
  // originais no relatório de não posicionados e bloqueiam a fabricação.
  const invalid = grainGroupErrors(pieces, settings);
  const validPieces = pieces.filter((p) => !invalid.has(p.id));
  // Agrupa por espessura + material e roda o otimizador em cada grupo separadamente.
  const groups = new Map<string, Piece[]>();
  for (const p of validPieces) {
    const k = groupKey(p, settings);
    const arr = groups.get(k);
    if (arr) arr.push(p);
    else groups.set(k, [p]);
  }
  const offcutsFor = (k: string) => offcuts.filter((o) => offcutKey(o.material, o.thickness) === k);

  const materialGroups = [...groups];
  const budgets = materialGroups.map(([, group]) => {
    if (!options.advanced) return { weight: 1, minimum: 0 };
    const minimum = calculateNestingAreaBounds(group, settings)[0]?.minimumFullSheets ?? 0;
    const { sheet } = settings;
    const usable = { x: sheet.margin, y: sheet.margin, width: sheet.width - 2 * sheet.margin, height: sheet.height - 2 * sheet.margin };
    const gap = specForThickness(sheet, group[0]?.thickness ?? sheet.thickness).gap;
    const remaining = makeGrainBlocks(expandInstances(group, settings).list, group, gap).sort(SORTERS[0]);
    let estimate = 0;
    while (remaining.length) {
      if (!packSheetOrdered(remaining, usable, gap, "CP").placed.length) break;
      estimate++;
    }
    const weight = Math.max(1, estimate - minimum) * (1 + Number(group.some((p) => (p.contour?.length ?? 0) >= 3)));
    return { weight, minimum };
  });
  const totalWeight = budgets.reduce((total, budget) => total + budget.weight, 0);
  const partials = materialGroups.map(([key, group], index) => {
    const budget = budgets[index]!;
    let reported = 0;
    const result = runNestingGroup(group, settings, (pct) => {
      reported = Math.max(reported, Math.min(99, pct));
      onProgress?.(Math.floor((index + reported / 100) * 100 / materialGroups.length));
    }, offcutsFor(key), {
      ...options,
      timeLimitMs: (options.timeLimitMs ?? 6000) * budget.weight / totalWeight,
    }, budget.minimum);
    onProgress?.(Math.floor((index + 1) * 100 / materialGroups.length));
    return result;
  });
  const sheets: NestedSheet[] = [];
  for (const r of partials) for (const s of r.sheets) sheets.push({ ...s, index: sheets.length + 1 });
  const namedSheets = assignSheetMaterialIndexes(sheets);
  onProgress?.(100);
  return {
    sheets: namedSheets,
    unplaced: [
      ...partials.flatMap((r) => r.unplaced),
      ...pieces.filter((p) => invalid.has(p.id)).map((p) => ({
        pieceId: p.id, code: p.code, reason: invalid.get(p.id)!,
      })),
    ],
    totalPieces: namedSheets.reduce((a, s) => a + s.items.length, 0),
    averageUtilization: areaWeightedUtilization(namedSheets),
    createdAt: new Date().toISOString(),
  };
}

function runNestingGroup(
  pieces: Piece[],
  settings: ProjectSettings,
  onProgress?: (pct: number) => void,
  offcuts: Offcut[] = [],
  options: NestingOptions = {},
  minimum = 0,
): NestingResult {
  const first = pieces[0];
  const groupThickness = first ? (first.thickness ?? settings.sheet.thickness) : settings.sheet.thickness;
  settings = { ...settings, sheet: specForThickness(settings.sheet, groupThickness) };
  if (pieces.some((piece) => piece.operations.some((op) => isRhexVBitBevel(op) && (op.depth ?? 0) > 0))) {
    const gap = Math.max(settings.sheet.gap, VBIT_EDGE_CLEARANCE);
    const margin = Math.max(settings.sheet.margin, VBIT_EDGE_CLEARANCE);
    settings = { ...settings, sheet: { ...settings.sheet, gap, thickGap: gap, margin } };
  }
  const { sheet } = settings;
  const groupMaterial = first ? first.material || sheet.material || null : sheet.material || null;
  const usable: Rect = {
    x: sheet.margin,
    y: sheet.margin,
    width: sheet.width - 2 * sheet.margin,
    height: sheet.height - 2 * sheet.margin,
  };
  const { list, skipped } = expandInstances(pieces, settings);
  const grainBlocks = makeGrainBlocks(list, pieces, sheet.gap);
  const hasGrainGroups = grainBlocks.some((p) => !!p.grainGroupId);
  const byId = new Map(pieces.map((p) => [p.id, p]));
  // Ao agrupar, usar envelope retangular conservador para OUTRAS peças
  // de contorno irregular do material; preenchimento por contorno nunca pode
  // separar os membros do bloco.
  const hasContours = !hasGrainGroups && pieces.some((p) => (p.contour?.length ?? 0) >= 3 || p.operations.some((op) => op.type === "INNER_CUT" || op.type === "RECESS"));
  const origin = settings.cnc?.sheetOrigin ?? "bl";

  // Peças que não caberiam em nenhuma chapa (nem rotacionadas) → registradas antes.
  const impossible: NestingResult["unplaced"] = [];
  let feasible: Instance[] = [];
  for (const inst of grainBlocks) {
    const fits =
      (inst.width <= usable.width + 1e-9 && inst.height <= usable.height + 1e-9) ||
      (inst.allowRotation && inst.height <= usable.width + 1e-9 && inst.width <= usable.height + 1e-9);
    if (fits) feasible.push(inst);
    else for (const member of inst.members ?? [inst])
      impossible.push({
        pieceId: member.pieceId,
        code: member.code,
        reason: inst.grainGroupId
          ? `Grupo de veio não cabe inteiro na área útil ${usable.width} × ${usable.height} mm`
          : `Não cabe na área útil ${usable.width} × ${usable.height} mm`,
      });
  }

  // Sobras do estoque primeiro (menores antes, para guardar as grandes).
  const offcutSheets: { offcut: Offcut; s: MaxRectsSheet }[] = [];
  const totalFeasible = feasible.length;
  for (const offcut of [...offcuts].sort((a, b) => a.width * a.height - b.width * b.height)) {
    if (!feasible.length) break;
    const ou: Rect = {
      x: sheet.margin,
      y: sheet.margin,
      width: offcut.width - 2 * sheet.margin,
      height: offcut.height - 2 * sheet.margin,
    };
    if (ou.width <= 0 || ou.height <= 0) continue;
    let best: { s: MaxRectsSheet; rest: Instance[]; used: number } | null = null;
    for (const sorter of SORTERS) {
      for (const h of HEURISTICS) {
        const rest = [...feasible].sort(sorter);
        const s = packSheet(rest, ou, sheet.gap, h);
        const used = s.placed.reduce((a, p) => a + p.width * p.height, 0);
        if (s.placed.length && (!best || used > best.used)) best = { s, rest, used };
      }
    }
    if (best) {
      if (hasContours) best.s.placed = fillByContour(best.rest, orientSheetItems(best.s.placed, offcut.width, offcut.height, origin, byId, settings), ou, settings, byId, origin);
      offcutSheets.push({ offcut, s: best.s });
      feasible = best.rest;
    }
  }

  const lowerBound = offcutSheets.length ? 0 : minimum;

  // Busca multi-estratégia: combina ordenações e heurísticas de encaixe e mantém
  // o melhor resultado (menos chapas → maior aproveitamento).
  let bestSheets: MaxRectsSheet[] | null = null;
  let bestKey: number[] = [];
  let bestOrder: Instance[] = [];
  let bestH: OrderedHeuristic = "CP";
  let bestOrdered = true;
  let bestEnhanced = false;
  const ORDERED_H: OrderedHeuristic[] = ["CP", ...HEURISTICS];
  const validContourLayout = (layouts: MaxRectsSheet[]) => layouts.every((layout) =>
    layout.placed.every((item, index) => {
      const piece = byId.get(item.pieceId);
      return piece && allowedRotations(piece, settings).includes(item.rotation) &&
        shapeWithinSheet(item, piece, sheet.width, sheet.height, sheet.margin) &&
        layout.placed.slice(index + 1).every((other) => {
          const otherPiece = byId.get(other.pieceId);
          return otherPiece && shapesClear(item, piece, other, otherPiece, settings, sheet.gap);
        });
    }),
  );
  const compactedContours = new WeakMap<PlacedPiece[], PlacedPiece[]>();
  const sizeBlockByInstance = new Map<string, string>();
  const scoreLayout = (layouts: MaxRectsSheet[]) => {
    const boards = layouts.map((layout, index): NestedSheet => {
      const board = {
        index: index + 1, materialIndex: index + 1, material: groupMaterial,
        thickness: groupThickness, width: sheet.width, height: sheet.height,
        items: layout.placed, usedArea: 0, usableArea: layout.usableArea, utilization: 0,
      };
      // Candidatos de contorno já estão nas coordenadas físicas da chapa.
      if (!hasContours) return board;
      const cached = compactedContours.get(layout.placed);
      if (cached) return { ...board, items: cached };
      const compacted = squeezeSheetTowardsOrigin(board, byId, settings, isSmallPiece, sizeBlockByInstance);
      compactedContours.set(layout.placed, compacted.items);
      return compacted;
    });
    return planKey(boards, byId, settings);
  };
  const consider = (current: MaxRectsSheet[], candidate: MaxRectsSheet[]) => {
    if (!candidate.length || !validContourLayout(candidate)) return false;
    if (lex(scoreLayout(candidate), scoreLayout(current)) >= 0) return false;
    current.splice(0, current.length, ...candidate);
    return true;
  };
  const finalists: MaxRectsSheet[][] = [];
  let protectedBlocks = new Set<string>();
  const packAll = (order: Instance[], h: OrderedHeuristic, ordered = true, enhanced = false) => {
    const remaining = [...order];
    const sheets: MaxRectsSheet[] = [];
    let guard = 0;
    while (remaining.length && guard++ < 5000) {
      const s = ordered || h === "CP"
        ? packSheetOrdered(remaining, usable, sheet.gap, h, enhanced)
        : packSheet(remaining, usable, sheet.gap, h, enhanced);
      if (!s.placed.length) break;
      sheets.push(s);
    }
    const area = (s: MaxRectsSheet) => s.placed.reduce((b, p) => b + p.width * p.height, 0);
    const totalUsed = sheets.reduce((a, s) => a + area(s), 0);
    const placedCount = sheets.reduce((a, s) => a + s.placed.length, 0);
    const last = sheets[sheets.length - 1];
    // Sobra útil: MaxRects mantém retângulos livres válidos sem peças no interior.
    // Priorizamos o maior retângulo contínuo na última chapa, sem abrir chapa extra.
    const maxResidual = last ? last.free.reduce((max, f) => Math.max(max, f.width * f.height), 0) : 0;
    const usefulResidual = last ? maxResidual / Math.max(1, last.usableArea) : 0;
    const distance = sheets.reduce((sum, sh) => sum + sh.placed.reduce((n, p) =>
      n + originGravity(p.x, p.y, usable), 0), 0);
    const edgeRisks = sheets.reduce((n, sh) => n + sh.placed.reduce((sum, item) =>
      sum + smallEdgePenalty(item.x, item.y, item.width, item.height, usable, sheet.gap,
        protectedBlocks.has(item.instanceId)), 0), 0);
    // A escolha anterior priorizava -usefulResidual ANTES de concentrar peças
    // nas chapas iniciais. Em lotes que exigem 2 chapas, isso deixava a
    // segunda quase vazia com peças em extremidades opostas (ex.: CUMARU).
    // Mais importante: nenhuma chapa a mais e nem peça não posicionada.
    // Depois, proteger pequenas; entre opções igualmente seguras, primeiro
    // esgotar a chapa inicial e depois compactar a última.
    return { sheets, key: [feasible.length - placedCount, sheets.length,
      ...(options.advanced ? [edgeRisks] : []),
      last ? area(last) : 0, last ? sheetFootprintArea(last.placed) : 0,
      -usefulResidual, distance, -totalUsed] };
  };
  const extraSorters = options.advanced ? (feasible.length <= 180 ? SORTERS : [SORTERS[0]!, SORTERS[5]!]) : [];
  const extraTrials: [OrderedHeuristic, boolean][] = [["CP", true], ["BSSF", true], ["BSSF", false], ["BAF", false]];
  const combos = SORTERS.length * (HEURISTICS.length + ORDERED_H.length) + extraSorters.length * extraTrials.length;
  let done = 0;

  const groupSet = new Set((settings.groupSameSizeMaterials ?? []).map((m) => m.trim().toUpperCase()));
  const grouped = !hasGrainGroups && groupSet.has((groupMaterial ?? "").trim().toUpperCase());
  // Agrupamento por tamanho: busca local embaralharia os blocos; fica desligada.
  const advanced = !grouped && !!options.advanced && feasible.length > 2;
  if (grouped && !hasContours) feasible = makeSizeBlocks(feasible, usable, sheet.gap);
  protectedBlocks = new Set(feasible.filter((inst) => inst.members?.some((m) => isSmallPiece(m.width, m.height)))
    .map((inst) => `${inst.pieceId}#${inst.copyIndex}`));
  for (const sorter of SORTERS) {
    let finalist: ReturnType<typeof packAll> | undefined;
    const order = [...feasible].sort(sorter);
    const trials: [OrderedHeuristic, boolean][] = [
      ...HEURISTICS.map((h): [OrderedHeuristic, boolean] => [h, false]),
      ...ORDERED_H.map((h): [OrderedHeuristic, boolean] => [h, true]),
    ];
    for (const [h, ordered] of trials) {
      const trial = packAll(order, h, ordered);
      const { sheets, key } = trial;
      if (!finalist || lex(key, finalist.key) < 0) finalist = trial;
      if (!bestSheets || lex(key, bestKey) < 0) {
        bestSheets = sheets;
        bestKey = key;
        bestOrder = order;
        bestH = h;
        bestOrdered = ordered;
        bestEnhanced = false;
      }
      done++;
      onProgress?.(Math.round((done / combos) * (advanced ? 35 : 80)));
    }
    if (finalist) finalists.push(finalist.sheets);
  }

  // Busca adicional preserva a estratégia anterior como fallback. Os quatro
  // cantos e os recuos permitem preencher vazios ignorados pelo primeiro encaixe.
  for (const sorter of extraSorters) {
    const order = [...feasible].sort(sorter);
    for (const [h, ordered] of extraTrials) {
      const result = packAll(order, h, ordered, true);
      if (!bestSheets || lex(result.key, bestKey) < 0) {
        bestSheets = result.sheets;
        bestKey = result.key;
        bestOrder = order;
        bestH = h;
        bestOrdered = ordered;
        bestEnhanced = true;
      }
      done++;
      onProgress?.(Math.round((done / combos) * (advanced ? 35 : 80)));
    }
  }

  // Busca local (modo avançado): trocas/inserções na ordem das peças avaliadas
  // pelo empacotador real; aceita só melhorias (ou empates com sobra maior).
  if (advanced && bestSheets && bestSheets.length > Math.max(1, lowerBound)) {
    const rand = mulberry32(feasible.length * 7919 + Math.round(usable.width * 31 + usable.height));
    const limit = Math.max(100, Math.round((options.timeLimitMs ?? 3000) * 0.6));
    const t0 = Date.now();
    let order = bestOrder;
    let iter = 0;
    while (Date.now() - t0 < limit && iter < 20000 && bestSheets!.length > lowerBound) {
      iter++;
      const cand = [...order];
      const n = cand.length;
      const i = Math.floor(rand() * n);
      let j = Math.floor(rand() * n);
      if (i === j) j = (j + 1) % n;
      const move = rand();
      const lastSheet = bestSheets![bestSheets!.length - 1];
      if (move < 0.2 && lastSheet && bestSheets!.length > 1) {
        // Eliminação de chapa: puxa uma peça da última chapa para o início da fila.
        const ids = new Set(lastSheet.placed.map((p) => p.instanceId));
        const idxs = cand.map((c, k) => (ids.has(`${c.pieceId}#${c.copyIndex}`) ? k : -1)).filter((k) => k >= 0);
        if (idxs.length) {
          const from = idxs[Math.floor(rand() * idxs.length)]!;
          const [it] = cand.splice(from, 1);
          cand.splice(Math.floor(rand() * Math.max(1, Math.floor(n / 2))), 0, it!);
        }
      } else if (move < 0.55) [cand[i], cand[j]] = [cand[j]!, cand[i]!];
      else if (move < 0.88) { const [it] = cand.splice(i, 1); cand.splice(j, 0, it!); }
      else { const a = Math.min(i, j), b = Math.max(i, j); cand.splice(a, b - a + 1, ...cand.slice(a, b + 1).reverse()); }
      const h = rand() < 0.15 ? ORDERED_H[Math.floor(rand() * ORDERED_H.length)]! : bestH;
      const ordered = h === "CP" || bestOrdered;
      const r = packAll(cand, h, ordered, bestEnhanced);
      if (lex(r.key, bestKey) <= 0) {
        if (lex(r.key, bestKey) < 0) { bestSheets = r.sheets; bestKey = r.key; bestH = h; bestOrdered = ordered; }
        order = cand;
      }
      if (iter % 10 === 0) onProgress?.(35 + Math.round(Math.min(1, (Date.now() - t0) / limit) * 35));
    }
  }

  const sheetsOut = [...(bestSheets ?? [])];
  if (advanced && !hasGrainGroups && !hasContours) {
    for (const finalist of finalists) consider(sheetsOut, finalist);
  }
  const groupedContourPool = hasGrainGroups && pieces.some((p) => (p.contour?.length ?? 0) >= 3)
    ? [...feasible] : [];
  if (hasGrainGroups) {
    const blocks = new Map(grainBlocks.filter((f) => f.grainGroupId)
      .map((f) => [`${f.pieceId}#${f.copyIndex}`, f]));
    for (const s of sheetsOut)
      s.placed = s.placed.flatMap((p) => explodeBlock(p, blocks.get(p.instanceId), sheet.gap));
    for (const item of offcutSheets)
      item.s.placed = item.s.placed.flatMap((p) => explodeBlock(p, blocks.get(p.instanceId), sheet.gap));
    feasible = feasible.flatMap((f) => f.members ?? [f]);
  }
  if (grouped && !hasContours) {
    const blocks = new Map(feasible.filter((f) => f.members).map((f) => [`${f.pieceId}#${f.copyIndex}`, f]));
    for (const [blockId, block] of blocks) {
      for (const member of block.members ?? []) sizeBlockByInstance.set(`${member.pieceId}#${member.copyIndex}`, blockId);
    }
    // Quando o usuário ativa "Agrupar peças iguais", a compactação trabalha
    // sobre os blocos inteiros ANTES de expandir seus membros. Nunca separa
    // componentes de um bloco nem modifica as regras de veio.
    compactLastSheet(sheetsOut, byId, settings, blocks);
    for (const s of sheetsOut) s.placed = s.placed.flatMap((p) => explodeBlock(p, blocks.get(p.instanceId), sheet.gap));
    feasible = feasible.flatMap((f) => f.members ?? [f]);
  }
  // Agrupamentos de peças iguais e grupos de veio são indivisíveis.
  if (!hasContours && !hasGrainGroups && !grouped) {
    consolidateLastSheets(sheetsOut, byId, settings);
    // Reempacota a última chapa após a redistribuição: no algoritmo anterior
    // as peças remanescentes conservavam as posições dispersas do primeiro
    // encaixe, mesmo quando uma faixa compacta cabia sem risco adicional.
    compactLastSheet(sheetsOut, byId, settings);
  }
  if (hasContours) {
    // The MaxRects result remains a safe baseline; contour candidates may add
    // pieces in free voids without ever removing a previously placed part.
    const rest = [...feasible].filter((inst) => !sheetsOut.some((s) => s.placed.some((p) => p.instanceId === `${inst.pieceId}#${inst.copyIndex}`)));
    for (const s of sheetsOut) s.placed = fillByContour(rest, orientSheetItems(s.placed, sheet.width, sheet.height, origin, byId, settings), usable, settings, byId, origin);
    // Compare a contour-first layout as well: concave profiles may interleave
    // even when their bounding boxes would not permit MaxRects to place them.
    const trial = [...feasible].sort(SORTERS[0]);
    const contourSheets: MaxRectsSheet[] = [];
    let guard = 0;
    while (trial.length && guard++ < 5000 && feasible.length <= 120) {
      const sheet = new MaxRectsSheet(usable, settings.sheet.gap);
      sheet.placed = fillByContour(trial, [], usable, settings, byId, origin);
      if (!sheet.placed.length) break;
      contourSheets.push(sheet);
    }
    if (!trial.length) consider(sheetsOut, contourSheets);
    if (!trial.length && advanced && feasible.length > 25 && options.contourMultiStart !== false && contourSheets.length > sheetsOut.length) {
      const areas = new Map([...byId].map(([id, piece]) => [id, actualArea(piece)]));
      const areaOf = (id: string) => areas.get(id)!;
      const occupied = (layout: MaxRectsSheet) => layout.placed.reduce((sum, item) => sum + areaOf(item.pieceId), 0);
      const candidates = sheetsOut.flatMap((baseline, index) => {
        const alternative = contourSheets[index]!;
        const gain = occupied(alternative) - occupied(baseline);
        const interlocks = alternative.placed.some((item, i) => alternative.placed.slice(i + 1).some((other) => checkCollision(item, other)));
        return gain > 1 && interlocks && alternative.placed.length > baseline.placed.length ? [{ alternative, index, gain }] : [];
      }).sort((a, b) => b.gain - a.gain);
      const deadline = Date.now() + 5000;
      for (const { alternative, index } of candidates.slice(0, 2)) {
        const fixed = new Set(alternative.placed.map(({ instanceId }) => instanceId));
        const rest = feasible.filter(({ pieceId, copyIndex }) => !fixed.has(`${pieceId}#${copyIndex}`));
        const packed = packContourRemainder(rest, sheetsOut.length - 1, usable, sheet.gap, areaOf, deadline);
        if (!packed) continue;
        for (const layout of packed) layout.placed = orientSheetItems(layout.placed, sheet.width, sheet.height, origin, byId, settings);
        packed.splice(index, 0, alternative);
        consider(sheetsOut, packed);
      }
    }
  }
  // Busca multissemente só para lotes pequenos com contornos válidos.
  // Prioriza a quantidade de chapas, nunca desloca peças já aceitas sem
  // primeiro provar que TODAS cabem, conservando geometria, GAP e veio.
  // O resultado antigo continua sendo o fallback em todos os casos.
  const hasIrregularContour = pieces.some((p) => (p.contour?.length ?? 0) >= 3);
  if (hasContours && hasIrregularContour && options.contourMultiStart !== false
    && sheetsOut.length > 1 && sheetsOut.length <= 5
    && feasible.length >= 2 && feasible.length <= 25) {
    const areaOf = (inst: Instance) => actualArea(byId.get(inst.pieceId)!);
    const wasteOf = (inst: Instance) => inst.width * inst.height - areaOf(inst);
    const sorters: Sorter[] = [
      (a, b) => areaOf(a) - areaOf(b) || b.width * b.height - a.width * a.height,
      (a, b) => wasteOf(b) - wasteOf(a) || areaOf(b) - areaOf(a),
      (a, b) => wasteOf(a) - wasteOf(b) || areaOf(b) - areaOf(a),
    ];
    // Prazo total compartilhado entre as estratégias, nunca por peça.
    const deadline = Date.now() + 1200;
    const expected = new Set(feasible.map((inst) => `${inst.pieceId}#${inst.copyIndex}`));
    for (const sorter of sorters) {
      if (Date.now() >= deadline || sheetsOut.length <= 1) break;
      const trial = [...feasible].sort(sorter);
      const candidate: MaxRectsSheet[] = [];
      while (trial.length && candidate.length <= sheetsOut.length && Date.now() < deadline) {
        const alternative = new MaxRectsSheet(usable, sheet.gap);
        alternative.placed = fillByContour(trial, [], usable, settings, byId, origin, deadline);
        if (!alternative.placed.length) break;
        candidate.push(alternative);
      }
      if (trial.length || !candidate.length || candidate.length > sheetsOut.length) continue;
      const all = candidate.flatMap((s) => s.placed);
      if (all.length !== expected.size || new Set(all.map((p) => p.instanceId)).size !== expected.size
        || all.some((p) => !expected.has(p.instanceId))) continue;
      consider(sheetsOut, candidate);
    }
  }

  // O bloco de veio tem sua geometria retangular própria durante a busca.
  // Somente as peças originais aparecem no resultado e mantêm ordem e rotação.
  if (groupedContourPool.length && groupedContourPool.length <= 120) {
    const blocks = new Map<string, Instance>();
    const shapes = new Map(byId);
    const remaining = groupedContourPool.map((instance) => {
      if (!instance.grainGroupId) return instance;
      let id = `\u0000grain:${instance.grainGroupId}`;
      while (shapes.has(id)) id += ":";
      const first = byId.get(instance.pieceId)!;
      shapes.set(id, {
        ...first, id, width: instance.width, height: instance.height, thickness: null,
        material: "", grainDirection: "none", rotationLocked: true,
        contour: null, operations: [],
      });
      blocks.set(id, instance);
      return { ...instance, pieceId: id, baseRotation: 0 as const };
    }).sort(SORTERS[0]);
    const deadline = Date.now() + Math.max(700, options.timeLimitMs ?? 1000);
    const candidate: MaxRectsSheet[] = [];
    while (remaining.length && candidate.length < sheetsOut.length && Date.now() < deadline) {
      const layout = new MaxRectsSheet(usable, sheet.gap);
      const filled = fillByContour(remaining, [], usable, settings, shapes, origin, deadline, true);
      if (!filled.length) break;
      layout.placed = filled.flatMap((item) => explodeBlock(item, blocks.get(item.pieceId), sheet.gap));
      candidate.push(layout);
    }
    if (!remaining.length && candidate.length < sheetsOut.length && validContourLayout(candidate)) {
      // Estas posições já vêm no sistema físico da chapa.
      for (const layout of candidate) layout.physical = true;
      sheetsOut.splice(0, sheetsOut.length, ...candidate);
    }
  }

  onProgress?.(85);
  if (advanced && !hasGrainGroups && sheetsOut.length > Math.max(1, lowerBound)) {
    const deadline = Date.now() + Math.max(150, (options.timeLimitMs ?? 3000) * 0.4);
    const byInstance = new Map(feasible.map((i) => [`${i.pieceId}#${i.copyIndex}`, i]));
    const area = (layout: MaxRectsSheet) => layout.placed.reduce((sum, p) => sum + p.width * p.height, 0);
    const random = mulberry32(feasible.length * 773 + Math.round(sheet.width));
    // Selecione janelas pelo espaço livre e inclua chapas de qualquer posição.
    // Cada tentativa recoloca todas as instâncias da janela antes de adotá-la.
    for (let round = 0; round < 3 && sheetsOut.length > Math.max(1, lowerBound) && Date.now() < deadline; round++) {
      const sparse = sheetsOut.map((layout, index) => ({ index, area: area(layout) }))
        .sort((a, b) => a.area - b.area || b.index - a.index).slice(0, 10);
      const windows: number[][] = [];
      for (const [i, first] of sparse.entries()) {
        for (const [j, second] of sparse.entries()) {
          if (j <= i || (!hasContours && first.area + second.area > usable.width * usable.height)) continue;
          windows.push([first.index, second.index]);
        }
      }
      for (const [i, first] of sparse.entries()) {
        for (const [j, second] of sparse.entries()) {
          if (j <= i) continue;
          for (const third of sparse.slice(j + 1)) {
            if (!hasContours && first.area + second.area + third.area > 2 * usable.width * usable.height) continue;
            windows.push([first.index, second.index, third.index]);
          }
        }
      }
      let changed = false;
      for (const indices of windows) {
        if (Date.now() >= deadline) break;
        const pool = indices.flatMap((i) => sheetsOut[i]!.placed.map((p) => byInstance.get(p.instanceId)!));
        if (pool.length > 32 || pool.some((p) => !p)) continue;
        for (let attempt = 0; attempt < 20 && Date.now() < deadline; attempt++) {
          const order = [...pool].sort(SORTERS[attempt % SORTERS.length]!);
          if (attempt >= SORTERS.length) {
            for (let i = order.length - 1; i > 0; i--) {
              const j = Math.floor(random() * (i + 1));
              [order[i], order[j]] = [order[j]!, order[i]!];
            }
          }
          const candidate: MaxRectsSheet[] = [];
          while (order.length && candidate.length < indices.length - 1 && Date.now() < deadline) {
            const layout = hasContours
              ? new MaxRectsSheet(usable, sheet.gap)
              : attempt % 4 === 3
                ? packSheet(order, usable, sheet.gap, HEURISTICS[Math.floor(attempt / 4) % HEURISTICS.length]!, false)
                : packSheetOrdered(order, usable, sheet.gap, ORDERED_H[attempt % ORDERED_H.length]!, attempt % 2 === 0);
            if (hasContours) layout.placed = fillByContour(order, [], usable, settings, byId, origin, deadline, attempt % 2 === 1);
            if (!layout.placed.length) break;
            candidate.push(layout);
          }
          if (order.length) continue;
          const next = sheetsOut.filter((_, i) => !indices.includes(i));
          next.splice(Math.min(...indices), 0, ...candidate);
          if (consider(sheetsOut, next)) { changed = true; break; }
        }
        if (changed) break;
      }
      if (!changed) break;
      onProgress?.(90 + round * 2);
    }
  }

  const placedIds = new Set([
    ...sheetsOut.flatMap((s) => s.placed.map((p) => p.instanceId)),
    ...offcutSheets.flatMap((o) => o.s.placed.map((p) => p.instanceId)),
  ]);
  const unplaced = [...skipped, ...impossible];
  for (const inst of list) {
    if (impossible.some((u) => u.pieceId === inst.pieceId)) continue;
    if (!placedIds.has(`${inst.pieceId}#${inst.copyIndex}`))
      unplaced.push({ pieceId: inst.pieceId, code: inst.code, reason: "Não foi possível posicionar nesta configuração" });
  }
  void totalFeasible;

  const toSheet = (s: MaxRectsSheet, width: number, height: number, offcutId?: string): NestedSheet => {
    const usedArea = s.placed.reduce((a, p) => a + (byId.has(p.pieceId) ? actualArea(byId.get(p.pieceId) as Piece) : p.width * p.height), 0);
    return {
      index: 0,
      materialIndex: 0,
      width,
      height,
      thickness: groupThickness,
      material: groupMaterial,
      items: hasContours || s.physical ? s.placed : preserveGrainOrder(orientSheetItems(s.placed, width, height, origin, byId, settings), pieces, origin, sheet.gap),
      usedArea,
      usableArea: s.usableArea,
      utilization: (usedArea / s.usableArea) * 100,
      ...(offcutId ? { offcutId } : {}),
    };
  };
  const nested: NestedSheet[] = [
    ...offcutSheets.map((o) => toSheet(o.s, o.offcut.width, o.offcut.height, o.offcut.id)),
    ...sheetsOut.map((s) => toSheet(s, sheet.width, sheet.height)),
  ].map((s, i) => {
    const numbered = { ...s, index: i + 1, materialIndex: i + 1 };
    const cached = compactedContours.get(s.items);
    const compacted = cached ? { ...numbered, items: cached }
      : squeezeSheetTowardsOrigin(numbered, byId, settings, isSmallPiece, s.offcutId ? undefined : sizeBlockByInstance);
    return compactCommonLines(compacted, byId, settings, sizeBlockByInstance);
  });
  if (options.advanced && !hasContours && !hasGrainGroups && !grouped && !settings.cnc?.commonLineEnabled && sheetsOut.length) {
    const tail = nested.at(-1)!;
    nested[nested.length - 1] = improveTailOffcut(tail, feasible, usable, byId, settings, origin);
  }
  onProgress?.(100);

  return {
    sheets: nested,
    unplaced,
    totalPieces: nested.reduce((a, s) => a + s.items.length, 0),
    averageUtilization: areaWeightedUtilization(nested),
    createdAt: new Date().toISOString(),
  };
}

/** Reserva uma faixa livre do lado oposto à origem e testa o encaixe das
 * mesmas peças. A comparação usa as sobras que o estoque de fato aceita. */
function improveTailOffcut(
  sheet: NestedSheet, feasible: Instance[], usable: Rect, byId: Map<string, Piece>,
  settings: ProjectSettings, origin: SheetOrigin,
): NestedSheet {
  const count = sheet.items.length;
  if (count < 2 || count > 48) return sheet;

  const gap = gapForSheet(settings.sheet, sheet.thickness);
  const ids = new Set(sheet.items.map((item) => item.instanceId));
  const instances = feasible.filter((item) => ids.has(`${item.pieceId}#${item.copyIndex}`));
  if (instances.length !== count) return sheet;

  const score = (board: NestedSheet) => {
    const areas = detectOffcuts([board], settings.sheet).map((r) => r.width * r.height);
    return [-(areas[0] ?? 0), -areas.reduce((sum, area) => sum + area, 0)];
  };
  const edgeRisk = (board: NestedSheet) => board.items.reduce((total, p) =>
    total + smallEdgePenalty(p.x, p.y, p.width, p.height, usable, gap), 0);
  const initialRisk = edgeRisk(sheet);
  let best = sheet;
  let bestScore = score(sheet);
  const orders = SORTERS.map((sorter) => [...instances].sort(sorter));

  for (const axis of ["height", "width"] as const) {
    const cross = axis === "height" ? "width" : "height";
    const minSide = (item: Instance) => item.allowRotation ? Math.min(item.width, item.height) : item[axis];
    let low = Math.max(sheet.usedArea / usable[cross], ...instances.map(minSide));
    // Para que uma faixa de borda inteira melhore a maior sobra atual, a
    // dimensão ocupada não pode exceder este limite, descontando o 2× GAP.
    let high = Math.min(usable[axis], sheet[axis] + bestScore[0]! / sheet[cross] - settings.sheet.margin - 2 * gap);
    for (let attempt = 0; attempt < 7 && high - low >= 1; attempt++) {
      const size = attempt === 0 ? high : (low + high) / 2;
      const strip = { ...usable, [axis]: size };
      let fits = false;
      for (const order of orders) for (const heuristic of ["CP", "BSSF"] as const) {
        const remaining = [...order];
        const trial = packSheetOrdered(remaining, strip, gap, heuristic, true, usable);
        if (remaining.length || trial.placed.length !== count) continue;
        const items = orientSheetItems(trial.placed, sheet.width, sheet.height, origin, byId, settings);
        const candidate = squeezeSheetTowardsOrigin({ ...sheet, items }, byId, settings, isSmallPiece);
        if (edgeRisk(candidate) > initialRisk) continue;
        fits = true;
        const key = score(candidate);
        if (lex(key, bestScore) < 0) {
          best = candidate;
          bestScore = key;
        }
      }
      if (fits) high = size;
      else if (attempt === 0) break;
      else low = size;
    }
  }
  return best;
}


/** Área do menor envelope que contém todas as peças de uma chapa.
 * Menor envelope = sobras menos fragmentadas (sem modificar a área utilizada). */
export function sheetFootprintArea(items: readonly PlacedPiece[]): number {
  if (!items.length) return 0;
  const x0 = Math.min(...items.map((it) => it.x));
  const y0 = Math.min(...items.map((it) => it.y));
  const x1 = Math.max(...items.map((it) => it.x + it.width));
  const y1 = Math.max(...items.map((it) => it.y + it.height));
  return Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
}

function tailEdgeRisk(s: MaxRectsSheet, usable: Rect, gap: number, blocks?: Map<string, Instance>): number {
  // Bloco de peças pequenas pode parecer grande em área: avalie o risco de
  // cada membro após sua expansão, não só do envelope do bloco.
  return s.placed.flatMap(p=>explodeBlock(p,blocks?.get(p.instanceId),gap))
    .reduce((sum, p) =>
      sum + smallEdgePenalty(p.x, p.y, p.width, p.height, usable, gap), 0);
}

/** Repactação determinística SOMENTE das peças já presentes na última chapa.
 * Não altera o número de chapas nem permite rotação incompatível com veio.
 * Prefere um envelope menor, mas nunca aceita mais peças pequenas nas bordas.
 * Não usa a segurança da sucção como suposição física: posicionamento é apenas
 * um auxílio; o operador continua responsável por validar a fixação.
 */
function compactLastSheet(
  sheets: MaxRectsSheet[], byId: Map<string, Piece>, settings: ProjectSettings,
  blocks?: Map<string, Instance>,
): void {
  if (sheets.length < 2) return;
  const index = sheets.length - 1;
  const original = sheets[index]!;
  const count = original.placed.length;
  // Limite evita custo elevado em lotes grandes; nunca retira peças do resultado.
  if (count < 2 || count > 48) return;
  const usable: Rect = {
    x: settings.sheet.margin, y: settings.sheet.margin,
    width: settings.sheet.width - 2 * settings.sheet.margin,
    height: settings.sheet.height - 2 * settings.sheet.margin,
  };
  const gap = settings.sheet.gap;
  const instances: Instance[] = [];
  for (const placed of original.placed) {
    const block = blocks?.get(placed.instanceId);
    if (block) {
      const rotated = ((block.baseRotation + 90) % 360) as Rotation;
      if (placed.rotation !== block.baseRotation &&
          !(block.allowRotation && placed.rotation === rotated)) return;
      instances.push(block);
      continue;
    }
    const piece = byId.get(placed.pieceId);
    if (!piece || piece.width === null || piece.height === null) return;
    const rots = allowedRotations(piece, settings);
    if (!rots.length || !rots.includes(placed.rotation)) return;
    const baseRotation = rots[0]!;
    const swapped = baseRotation === 90 || baseRotation === 270;
    instances.push({
      pieceId: piece.id, code: placed.code, copyIndex: placed.copyIndex,
      width: swapped ? piece.height : piece.width,
      height: swapped ? piece.width : piece.height,
      baseRotation, allowRotation: rots.includes(((baseRotation + 90) % 360) as Rotation),
    });
  }
  const expected = new Set(original.placed.map((p) => p.instanceId));
  let best = original;
  let bestSpread = sheetFootprintArea(original.placed);
  const initialRisk = tailEdgeRisk(original, usable, gap, blocks);
  let bestRisk = initialRisk;
  const bestGravity = (sh: MaxRectsSheet) =>
    sh.placed.reduce((sum, p) => sum + originGravity(p.x, p.y, usable), 0);
  let gravity = bestGravity(best);
  const orders: Instance[][] = [
    ...SORTERS.map(sorter => [...instances].sort(sorter)),
    [...instances].sort((a, b) => a.pieceId.localeCompare(b.pieceId) || a.copyIndex - b.copyIndex),
    [...instances],
  ];
  const trials: { h: OrderedHeuristic; ordered: boolean; enhanced: boolean }[] = [
    { h: "CP", ordered: true, enhanced: false },
    { h: "BSSF", ordered: true, enhanced: false },
    { h: "BAF", ordered: true, enhanced: false },
    { h: "BSSF", ordered: false, enhanced: false },
    { h: "CP", ordered: true, enhanced: true },
    { h: "BSSF", ordered: true, enhanced: true },
    { h: "BSSF", ordered: false, enhanced: true },
  ];
  for (const order of orders) for (const { h, ordered, enhanced } of trials) {
    const rest = [...order];
    const candidate = ordered || h === "CP"
      ? packSheetOrdered(rest, usable, gap, h, enhanced)
      : packSheet(rest, usable, gap, h as Heuristic, enhanced);
    if (rest.length || candidate.placed.length !== count ||
        new Set(candidate.placed.map(p => p.instanceId)).size !== expected.size ||
        candidate.placed.some(p => !expected.has(p.instanceId))) continue;
    const risk = tailEdgeRisk(candidate, usable, gap, blocks);
    // Nunca sacrifica a proteção existente para melhorar só a aparência.
    if (risk > initialRisk) continue;
    const spread = sheetFootprintArea(candidate.placed);
    const position = bestGravity(candidate);
    if (spread + 1 < bestSpread ||
        (Math.abs(spread - bestSpread) < 1 && (risk < bestRisk ||
          (risk === bestRisk && position + 0.001 < gravity)))) {
      best = candidate; bestSpread = spread; bestRisk = risk; gravity = position;
    }
  }
  sheets[index] = best;
}

/**
 * Densidade global (eliminação de chapa): tenta realocar as peças das últimas
 * chapas nos espaços livres das anteriores, maiores primeiro. Chapas que
 * esvaziam são removidas; parcialmente, a última fica menor (sobra maior).
 * Cada encaixe passa pela verificação explícita de colisão do MaxRects.
 */
function consolidateLastSheets(sheets: MaxRectsSheet[], byId: Map<string, Piece>, settings: ProjectSettings) {
  for (let pass = 0; pass < 3 && sheets.length > 1; pass++) {
    const last = sheets[sheets.length - 1]!;
    const items = [...last.placed].sort((a, b) => b.width * b.height - a.width * a.height);
    let moved = false;
    for (const item of items) {
      const piece = byId.get(item.pieceId);
      if (!piece) continue;
      const rots = allowedRotations(piece, settings);
      if (!rots.length || piece.width === null || piece.height === null) continue;
      const baseRotation = rots[0]!;
      const swapped = baseRotation === 90 || baseRotation === 270;
      const base: Instance = {
        pieceId: item.pieceId, code: item.code, copyIndex: item.copyIndex,
        width: swapped ? piece.height : piece.width,
        height: swapped ? piece.width : piece.height,
        allowRotation: rots.includes(((baseRotation + 90) % 360) as Rotation),
        baseRotation,
      };
      for (let k = 0; k < sheets.length - 1; k++) {
        const u = { x: settings.sheet.margin, y: settings.sheet.margin,
          width: settings.sheet.width - 2 * settings.sheet.margin,
          height: settings.sheet.height - 2 * settings.sheet.margin };
        const originalRisk = smallEdgePenalty(item.x, item.y, item.width, item.height, u, settings.sheet.gap);
        if (sheets[k]!.tryPlace(base, true, originalRisk)) {
          last.placed = last.placed.filter((p) => p.instanceId !== item.instanceId);
          moved = true;
          break;
        }
      }
    }
    if (!last.placed.length) sheets.pop();
    else if (!moved) break;
  }
}

/** Reposicionamento manual validado (arrastar peça no visualizador). */
export function canPlaceAt(
  sheetSpec: ProjectSettings["sheet"],
  items: PlacedPiece[],
  target: PlacedPiece,
  x: number,
  y: number,
  pieces?: Piece[],
  settings?: ProjectSettings,
): boolean {
  if (pieces && settings) {
    const byId = new Map(pieces.map((p) => [p.id, p]));
    const piece = byId.get(target.pieceId);
    if (piece) {
      const moved = { ...target, x, y };
      return shapeWithinSheet(moved, piece, sheetSpec.width, sheetSpec.height, sheetSpec.margin) && items.every((other) => {
        if (other.instanceId === target.instanceId) return true;
        const p = byId.get(other.pieceId);
        return p ? shapesClear(moved, piece, other, p, settings, sheetSpec.gap) : !checkCollision({ x, y, width: target.width, height: target.height }, other, sheetSpec.gap * 0.999);
      });
    }
  }
  const usable: Rect = {
    x: sheetSpec.margin,
    y: sheetSpec.margin,
    width: sheetSpec.width - 2 * sheetSpec.margin,
    height: sheetSpec.height - 2 * sheetSpec.margin,
  };
  const rect: Rect = { x, y, width: target.width, height: target.height };
  if (
    rect.x < usable.x - 1e-6 ||
    rect.y < usable.y - 1e-6 ||
    rect.x + rect.width > usable.x + usable.width + 1e-6 ||
    rect.y + rect.height > usable.y + usable.height + 1e-6
  )
    return false;
  return !items.some(
    (p) =>
      p.instanceId !== target.instanceId &&
      checkCollision(rect, { x: p.x, y: p.y, width: p.width, height: p.height }, sheetSpec.gap * 0.999),
  );
}
