import { compactCommonLines } from "./common-line";
/**
 * nestingService — nesting por MaxRects (Best Short Side Fit) com suporte a
 * veio, rotação restrita, margem e GAP. Arquitetura preparada para substituição
 * por algoritmo industrial (interface NestingInput/NestingResult estável).
 */
import { checkCollision, type Rect } from "./geometry";
import { assignSheetMaterialIndexes } from "./sheet-naming";
import type { NestedSheet, NestingResult, Piece, PlacedPiece, ProjectSettings, Rotation } from "./types";
import { detectOffcuts, offcutKey, type Offcut } from "./offcuts";
import type { SheetOrigin } from "./coordinates";
import { specForThickness } from "./import-sheet";
import { actualArea, outerContour, shapesClear, shapeWithinSheet } from "./nesting-shapes";
import { permittedGrainRotations } from "./material-grain";
import { grainGroupsOf, grainGroupErrors } from "./grain-groups";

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

/** Penaliza deslocamento relativo ao canto inferior esquerdo do espaço útil.
 * O peso tem escala de milímetros e desempata encaixes que antes subiam na chapa. */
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
    const protection = Math.max(20, gap * 2);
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
function packSheetOrdered(remaining: Instance[], usable: Rect, gap: number, h: OrderedHeuristic, enhanced = false): MaxRectsSheet {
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
          const risk = smallEdgePenalty(x, y, pw, ph, usable, gap, enhanced && groupedSmall);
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
function orientSheetItems(items: PlacedPiece[], width: number, height: number, origin: SheetOrigin, pieces: Piece[]): PlacedPiece[] {
  if (origin === "bl") return items;
  const byId = new Map(pieces.map((piece) => [piece.id, piece]));
  return items.map((item) => {
    const piece = byId.get(item.pieceId);
    const canRotate = piece && !piece.rotationLocked && !piece.grainGroup;
    return {
      ...item,
      x: origin === "br" || origin === "tr" ? width - item.x - item.width : item.x,
      y: origin === "tl" || origin === "tr" ? height - item.y - item.height : item.y,
      rotation: origin === "tr" && canRotate ? ((item.rotation + 180) % 360) as Rotation : item.rotation,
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

/** Candidate corners from real contour vertices (with GAP offsets so parts can
 *  nest into concave L/U notches and along curves), complemented by a bounded
 *  grid for openings whose walls do not align with bounding rectangles. */
function contourCandidates(items: PlacedPiece[], byId: Map<string, Piece>, usable: Rect, inst: Instance, origin: SheetOrigin, gap: number, candidatePiece?: Piece, rotation?: Rotation) {
  const right = origin === "br" || origin === "tr";
  const top = origin === "tl" || origin === "tr";
  const baseX = right ? usable.x + usable.width - inst.width : usable.x;
  const baseY = top ? usable.y + usable.height - inst.height : usable.y;
  const xs = new Set<number>([baseX]);
  const ys = new Set<number>([baseY]);
  const r = (v: number) => Math.round(v * 1000) / 1000;
  for (const item of items) {
    const piece = byId.get(item.pieceId);
    if (!piece) continue;
    const pts = outerContour(piece, item);
    // Arcos discretizados geram centenas de vértices: amostra no máx. ~32.
    const step = Math.max(1, Math.ceil(pts.length / 32));
    for (let k = 0; k < pts.length; k += step) {
      const p = pts[k]!;
      for (const x of [p.x, p.x + gap, p.x - inst.width, p.x - inst.width - gap]) xs.add(r(x));
      for (const y of [p.y, p.y + gap, p.y - inst.height, p.y - inst.height - gap]) ys.add(r(y));
    }
  }
  if (candidatePiece && rotation !== undefined && items.length) {
    // Alinhamento vértice-a-vértice: o ponto inicial do contorno da peça
    // candidata pode ser interno à sua bounding box (caso dos perfis L/U).
    // Apenas cria posições: a validação Clipper continua obrigatória.
    const virtual: PlacedPiece = {
      pieceId: candidatePiece.id, instanceId: "candidate", code: candidatePiece.code,
      copyIndex: 1, x: 0, y: 0, width: inst.width, height: inst.height, rotation,
    };
    const own = outerContour(candidatePiece, virtual);
    const sample = (points: typeof own) => points.filter((_, i) =>
      i % Math.max(1, Math.ceil(points.length / 12)) === 0);
    for (const item of items) {
      const existing = byId.get(item.pieceId);
      if (!existing) continue;
      for (const a of sample(outerContour(existing, item))) {
        for (const b of sample(own)) {
          for (const offset of [-gap, 0, gap]) {
            xs.add(r(a.x - b.x + offset));
            ys.add(r(a.y - b.y + offset));
          }
        }
      }
    }
  }
  const inX = (x: number) => x >= usable.x - 1e-6 && x + inst.width <= usable.x + usable.width + 1e-6;
  const inY = (y: number) => y >= usable.y - 1e-6 && y + inst.height <= usable.y + usable.height + 1e-6;
  const cx = [...xs].filter(inX), cy = [...ys].filter(inY);
  const grid = Math.max(30, Math.min(inst.width, inst.height) / 3);
  const gx: number[] = [], gy: number[] = [];
  if (items.length) {
    for (let x = usable.x; x <= usable.x + usable.width - inst.width; x += grid) gx.push(x);
    for (let y = usable.y; y <= usable.y + usable.height - inst.height; y += grid) gy.push(y);
  }
  const merge = (exact: number[], g: number[], desc: boolean, cap: number) => {
    const keep = exact.length >= cap ? exact : [...exact, ...g.filter((_, i) => i % Math.max(1, Math.ceil(g.length / (cap - exact.length))) === 0)];
    return [...new Set(keep)].sort((a, b) => desc ? b - a : a - b).slice(0, Math.max(cap, exact.length));
  };
  const balanced = (values: number[], desc: boolean) => {
    const ordered = [...new Set(values)].sort((a, b) => desc ? b - a : a - b);
    if (ordered.length <= 80) return ordered;
    // Preserve a dense region near the origin and sample the far end;
    // taking the first 80 only could discard every interlocking position.
    const first = ordered.slice(0, 48);
    const later = ordered.slice(48);
    for (let i = 0; i < 32; i++) first.push(later[Math.floor(i * (later.length - 1) / 31)]!);
    return [...new Set(first)].sort((a, b) => desc ? b - a : a - b);
  };
  return candidatePiece
    ? { orderedX: balanced([...cx, ...gx], right), orderedY: balanced([...cy, ...gy], top) }
    : { orderedX: merge(cx, gx, right, 40).slice(0, 80), orderedY: merge(cy, gy, top, 40).slice(0, 80) };
}

function fillByContour(remaining: Instance[], placed: PlacedPiece[], usable: Rect, settings: ProjectSettings, byId: Map<string, Piece>, origin: SheetOrigin, deadline = Date.now() + 4000, vertexAligned = false): PlacedPiece[] {
  const out = [...placed];
  const gap = settings.sheet.gap;
  for (let i = 0; i < remaining.length && out.length <= 120;) {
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
      const turn = rotation === 90 || rotation === 270;
      const w = turn ? inst.height : inst.width, h = turn ? inst.width : inst.height;
      const candidateInst = { ...inst, width: w, height: h };
      const { orderedX, orderedY } = contourCandidates(out, byId, usable, candidateInst, origin, gap,
        vertexAligned ? piece : undefined, vertexAligned ? rotation : undefined);
      let hit: PlacedPiece | null = null;
      for (const y of orderedY) {
        if (Date.now() > deadline) break;
        for (const x of orderedX) {
          const candidate: PlacedPiece = { instanceId: `${inst.pieceId}#${inst.copyIndex}`, pieceId: inst.pieceId, code: inst.code, x, y, width: w, height: h, rotation, copyIndex: inst.copyIndex };
          const box = { x, y, width: w, height: h };
          if (shapeWithinSheet(candidate, piece, usable.x * 2 + usable.width, usable.y * 2 + usable.height, usable.x) &&
              out.every((other) => {
                // Caixas afastadas pelo GAP já garantem folga: evita o teste caro de contorno.
                if (!checkCollision(box, other, gap)) return true;
                const p = byId.get(other.pieceId);
                return p ? shapesClear(candidate, piece, other, p, settings, gap) : false;
              })) {
            hit = candidate; break;
          }
        }
        if (hit) break;
      }
      if (hit) {
        // Bottom-left relativo ao ponto zero: menor Y, depois menor X.
        const ky = origin === "tl" || origin === "tr" ? -(hit.y + h) : hit.y;
        const kx = origin === "br" || origin === "tr" ? -(hit.x + w) : hit.x;
        const key = [Math.round(ky), Math.round(kx)];
        if (!foundKey || lex(key, foundKey) < 0) { found = hit; foundKey = key; }
      }
    }
    if (found) { out.push(found); remaining.splice(i, 1); }
    else i++;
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
  /** Experimento controlado de busca combinatória limitada para 3 chapas. */
  contourBeamSearch?: boolean;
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

/**
 * Tentativa experimental de encaixe em um número FIXO de chapas por busca
 * limitada em largura (beam). Cada estado contém posicionamentos válidos;
 * estados parciais NUNCA são utilizados como resultado de fabricação.
 *
 * Só atende grupos pequenos com contornos reais. O prazo é absoluto e todas
 * as rotações, margens e pares de peças são novamente verificados antes da
 * substituição do plano anterior.
 */
function searchContourTargetSheets(
  instances: Instance[], byId: Map<string, Piece>, settings: ProjectSettings,
  usable: Rect, target: number, deadline: number,
): PlacedPiece[][] | null {
  type State = { layouts: PlacedPiece[][]; areas: number[]; rank: number; serial: number };
  const sheetArea = usable.width * usable.height;
  const gap = settings.sheet.gap;
  const areaCache = new Map<string, number>();
  const physicalArea = (inst: Instance) => {
    let value = areaCache.get(inst.pieceId);
    if (value === undefined) {
      value = actualArea(byId.get(inst.pieceId)!);
      areaCache.set(inst.pieceId, value);
    }
    return value;
  };
  const orders: Sorter[] = [
    (a, b) => physicalArea(b) - physicalArea(a),
    (a, b) => Math.max(b.width, b.height) - Math.max(a.width, a.height),
    (a, b) => b.width * b.height - a.width * a.height,
    (a, b) => (b.width * b.height - physicalArea(b)) - (a.width * a.height - physicalArea(a)),
  ];
  const sample = (values: number[]) => {
    const sorted = values.length <= 24 ? values : [
      ...values.slice(0, 15),
      ...Array.from({ length: 9 }, (_, i) =>
        values[Math.floor(15 + i * (values.length - 16) / 8)]!),
    ];
    // Test corners and distant positions before nearby variants. Otherwise
    // the first-fit choice prunes paths whose initial placement is not compact.
    const result: number[] = [];
    for (let left = 0, right = sorted.length - 1; left <= right; left++, right--) {
      result.push(sorted[left]!);
      if (right !== left) result.push(sorted[right]!);
    }
    return result;
  };
  const isValid = (item: PlacedPiece, piece: Piece, placed: PlacedPiece[]) =>
    shapeWithinSheet(item, piece, usable.width + usable.x * 2, usable.height + usable.y * 2, usable.x)
    && placed.every((other) => {
      if (!checkCollision(item, other, gap)) return true;
      const op = byId.get(other.pieceId);
      return op ? shapesClear(item, piece, other, op, settings, gap) : false;
    });
  const itemArea = new Map(instances.map((i) => [`${i.pieceId}#${i.copyIndex}`, physicalArea(i)]));
  let serial = 0;
  for (const sorter of orders) {
    if (Date.now() >= deadline) break;
    const order = [...instances].sort(sorter);
    let beam: State[] = [{
      layouts: Array.from({ length: target }, (): PlacedPiece[] => []),
      areas: Array(target).fill(0), rank: 0, serial: serial++,
    }];
    for (const inst of order) {
      if (Date.now() >= deadline || !beam.length) { beam = []; break; }
      const piece = byId.get(inst.pieceId)!;
      const expanded: State[] = [];
      for (const state of beam) {
        if (Date.now() >= deadline) break;
        const firstEmpty = state.layouts.findIndex((layout) => layout.length === 0);
        const allowed = allowedRotations(piece, settings);
        for (let sheetIndex = 0; sheetIndex < target; sheetIndex++) {
          if (Date.now() >= deadline) break;
          if (firstEmpty >= 0 && sheetIndex > firstEmpty) break;
          if (state.areas[sheetIndex]! + physicalArea(inst) > sheetArea + 1e-6) continue;
          const prior = state.layouts[sheetIndex]!;
          for (const rotation of allowed) {
            if (Date.now() >= deadline) break;
            const turned = rotation === 90 || rotation === 270;
            const width = turned ? piece.height! : piece.width!;
            const height = turned ? piece.width! : piece.height!;
            if (width > usable.width + 1e-6 || height > usable.height + 1e-6) continue;
            const candidateInst = { ...inst, width, height };
            const axes = contourCandidates(prior, byId, usable, candidateInst, "bl", gap,
              piece, rotation);
            const xs = sample(axes.orderedX), ys = sample(axes.orderedY);
            let found = 0;
            const foundPositions: { x: number; y: number }[] = [];
            for (const y of ys) {
              if (Date.now() >= deadline || found >= 4) break;
              for (const x of xs) {
                if (Date.now() >= deadline || found >= 4) break;
                const candidate: PlacedPiece = {
                  instanceId: `${inst.pieceId}#${inst.copyIndex}`, pieceId: inst.pieceId,
                  code: inst.code, x, y, rotation, width, height, copyIndex: inst.copyIndex,
                };
                if (foundPositions.some((p) =>
                  Math.abs(p.x - x) < 120 && Math.abs(p.y - y) < 120)) continue;
                if (!isValid(candidate, piece, prior)) continue;
                foundPositions.push({ x, y });
                const layouts = [...state.layouts];
                layouts[sheetIndex] = [...prior, candidate];
                const areas = [...state.areas];
                areas[sheetIndex] += physicalArea(inst);
                const opened = layouts.filter((arr) => arr.length).length;
                const spread = layouts.reduce((sum, sh) => {
                  if (!sh.length) return sum;
                  const right = Math.max(...sh.map((p) => p.x + p.width)) - usable.x;
                  const top = Math.max(...sh.map((p) => p.y + p.height)) - usable.y;
                  return sum + right * top / sheetArea;
                }, 0);
                expanded.push({ layouts, areas, rank: opened * 4 + spread, serial: serial++ });
                found++;
              }
            }
          }
        }
      }
      // Keep multiple packing configurations instead of committing to the
      // first fit, but bound memory/time independently of lot size.
      expanded.sort((a, b) => a.rank - b.rank || a.serial - b.serial);
      const seen = new Set<string>();
      const byOpened = new Map<number, State[]>();
      for (const candidate of expanded) {
        const signature = candidate.layouts.map((layout) =>
          layout.map((p) => `${p.instanceId}@${Math.round(p.x)}:${Math.round(p.y)}:${p.rotation}`).join(",")
        ).join("|");
        if (seen.has(signature)) continue;
        seen.add(signature);
        const opened = candidate.layouts.filter((layout) => layout.length).length;
        const bucket = byOpened.get(opened) ?? [];
        bucket.push(candidate);
        byOpened.set(opened, bucket);
      }
      // Keep both compact and noncompact partial packings; otherwise beams
      // collapse into almost identical placements near the origin.
      beam = [...byOpened.values()].flatMap((bucket) => {
        const n = bucket.length;
        return [...new Set([0, Math.floor(n / 3), Math.floor(2 * n / 3), n - 1])]
          .map((i) => bucket[i]!);
      }).slice(0, 12);
    }
    for (const state of beam) {
      const placed = state.layouts.flat();
      if (placed.length !== instances.length || placed.length !== itemArea.size ||
          new Set(placed.map((p) => p.instanceId)).size !== placed.length ||
          placed.some((p) => !itemArea.has(p.instanceId))) continue;
      const valid = state.layouts.every((layout) => layout.every((item, index) => {
        const piece = byId.get(item.pieceId);
        return piece && allowedRotations(piece, settings).includes(item.rotation)
          && isValid(item, piece, layout.slice(0, index));
      }));
      if (valid) return state.layouts.filter((layout) => layout.length);
    }
  }
  return null;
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

  const keys = [...groups.keys()];
  const partials = keys.map((k, i) =>
    runNestingGroup(groups.get(k)!, settings, (pct) =>
      onProgress?.(Math.round(((i + pct / 100) / Math.max(1, keys.length)) * 100)),
      offcutsFor(k),
      { ...options, timeLimitMs: (options.timeLimitMs ?? 6000) / Math.max(1, keys.length) },
    ),
  );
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
    averageUtilization: namedSheets.length ? namedSheets.reduce((a, s) => a + s.utilization, 0) / namedSheets.length : 0,
    createdAt: new Date().toISOString(),
  };
}

function runNestingGroup(
  pieces: Piece[],
  settings: ProjectSettings,
  onProgress?: (pct: number) => void,
  offcuts: Offcut[] = [],
  options: NestingOptions = {},
): NestingResult {
  const first = pieces[0];
  const groupThickness = first ? (first.thickness ?? settings.sheet.thickness) : settings.sheet.thickness;
  settings = { ...settings, sheet: specForThickness(settings.sheet, groupThickness) };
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
      if (hasContours) best.s.placed = fillByContour(best.rest, orientSheetItems(best.s.placed, offcut.width, offcut.height, origin, pieces), ou, settings, byId, origin);
      offcutSheets.push({ offcut, s: best.s });
      feasible = best.rest;
    }
  }

  // Busca multi-estratégia: combina ordenações e heurísticas de encaixe e mantém
  // o melhor resultado (menos chapas → maior aproveitamento).
  let bestSheets: MaxRectsSheet[] | null = null;
  let bestKey: number[] = [];
  let bestOrder: Instance[] = [];
  let bestH: OrderedHeuristic = "CP";
  let bestOrdered = true;
  let bestEnhanced = false;
  const ORDERED_H: OrderedHeuristic[] = ["CP", ...HEURISTICS];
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
    return { sheets, key: [feasible.length - placedCount, sheets.length,
      ...(options.advanced ? [edgeRisks] : []),
      -usefulResidual, last ? area(last) : 0, distance, -totalUsed] };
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
    const order = [...feasible].sort(sorter);
    const trials: [OrderedHeuristic, boolean][] = [
      ...HEURISTICS.map((h): [OrderedHeuristic, boolean] => [h, false]),
      ...ORDERED_H.map((h): [OrderedHeuristic, boolean] => [h, true]),
    ];
    for (const [h, ordered] of trials) {
      const { sheets, key } = packAll(order, h, ordered);
      if (!bestSheets || lex(key, bestKey) < 0) {
        bestSheets = sheets;
        bestKey = key;
        bestOrder = order;
        bestH = h;
        bestOrdered = ordered;
        bestEnhanced = false;
      }
      done++;
      onProgress?.(Math.round((done / combos) * (advanced ? 40 : 100)));
    }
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
      onProgress?.(Math.round((done / combos) * (advanced ? 40 : 100)));
    }
  }

  // Busca local (modo avançado): trocas/inserções na ordem das peças avaliadas
  // pelo empacotador real; aceita só melhorias (ou empates com sobra maior).
  if (advanced && bestSheets && bestSheets.length > 0) {
    const rand = mulberry32(feasible.length * 7919 + Math.round(usable.width * 31 + usable.height));
    const limit = Math.max(300, options.timeLimitMs ?? 3000);
    const t0 = Date.now();
    let order = bestOrder;
    let iter = 0;
    while (Date.now() - t0 < limit && iter < 20000) {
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
      if (iter % 10 === 0) onProgress?.(40 + Math.round(Math.min(1, (Date.now() - t0) / limit) * 60));
    }
  }

  const sheetsOut = bestSheets ?? [];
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
    for (const s of sheetsOut) s.placed = s.placed.flatMap((p) => explodeBlock(p, blocks.get(p.instanceId), sheet.gap));
    feasible = feasible.flatMap((f) => f.members ?? [f]);
  }
  // Agrupamentos de peças iguais e grupos de veio são indivisíveis.
  if (!hasContours && !hasGrainGroups && !grouped) consolidateLastSheets(sheetsOut, byId, settings);
  if (hasContours) {
    // The MaxRects result remains a safe baseline; contour candidates may add
    // pieces in free voids without ever removing a previously placed part.
    const rest = [...feasible].filter((inst) => !sheetsOut.some((s) => s.placed.some((p) => p.instanceId === `${inst.pieceId}#${inst.copyIndex}`)));
    for (const s of sheetsOut) s.placed = fillByContour(rest, orientSheetItems(s.placed, sheet.width, sheet.height, origin, pieces), usable, settings, byId, origin);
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
    if (!trial.length && contourSheets.length && (contourSheets.length < sheetsOut.length || (contourSheets.length === sheetsOut.length && contourSheets[contourSheets.length - 1]!.placed.reduce((n, it) => n + it.width * it.height, 0) < sheetsOut[sheetsOut.length - 1]!.placed.reduce((n, it) => n + it.width * it.height, 0)))) {
      sheetsOut.splice(0, sheetsOut.length, ...contourSheets);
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
    const recoveredArea = (layouts: MaxRectsSheet[]) => {
      const temporary = layouts.map((layout, index): NestedSheet => ({
        index: index + 1, materialIndex: index + 1, material: groupMaterial,
        thickness: groupThickness, width: sheet.width, height: sheet.height,
        items: layout.placed, usedArea: 0, usableArea: layout.usableArea, utilization: 0,
      }));
      return detectOffcuts(temporary, sheet).reduce((total, r) => total + r.width * r.height, 0);
    };
    for (const sorter of sorters) {
      if (Date.now() >= deadline || sheetsOut.length <= 1) break;
      const trial = [...feasible].sort(sorter);
      const candidate: MaxRectsSheet[] = [];
      while (trial.length && candidate.length <= sheetsOut.length && Date.now() < deadline) {
        const alternative = new MaxRectsSheet(usable, sheet.gap);
        alternative.placed = fillByContour(trial, [], usable, settings, byId, origin, deadline, true);
        if (!alternative.placed.length) break;
        candidate.push(alternative);
      }
      if (trial.length || !candidate.length || candidate.length > sheetsOut.length) continue;
      const all = candidate.flatMap((s) => s.placed);
      if (all.length !== expected.size || new Set(all.map((p) => p.instanceId)).size !== expected.size
        || all.some((p) => !expected.has(p.instanceId))) continue;
      const valid = candidate.every((sh) => sh.placed.every((p, i) => {
        const piece = byId.get(p.pieceId);
        return piece && allowedRotations(piece, settings).includes(p.rotation)
          && shapeWithinSheet(p, piece, sheet.width, sheet.height, sheet.margin)
          && sh.placed.slice(i + 1).every((other) => {
            const otherPiece = byId.get(other.pieceId);
            return otherPiece && shapesClear(p, piece, other, otherPiece, settings, sheet.gap);
          });
      }));
      if (!valid) continue;
      // Never spend an extra sheet. With equal sheets, accept only a meaningful
      // increase in verified reusable rectangular offcut area.
      const better = candidate.length < sheetsOut.length
        || (candidate.length === sheetsOut.length
          && recoveredArea(candidate) > recoveredArea(sheetsOut) + 50_000);
      if (better) sheetsOut.splice(0, sheetsOut.length, ...candidate);
    }
  }

  if (hasIrregularContour && options.contourBeamSearch === true &&
      !offcutSheets.length && origin === "bl" &&
      sheetsOut.length === 4 && feasible.length >= 4 && feasible.length <= 18) {
    const candidate = searchContourTargetSheets(
      feasible, byId, settings, usable, 3, Date.now() + 8500,
    );
    if (candidate && candidate.length === 3) {
      const repacked = candidate.map((items) => {
        const sh = new MaxRectsSheet(usable, sheet.gap);
        sh.placed = items;
        return sh;
      });
      // Never replace the old solution with a partial layout.
      const originalIds = new Set(feasible.map((it) => `${it.pieceId}#${it.copyIndex}`));
      const resultIds = repacked.flatMap((sh) => sh.placed.map((it) => it.instanceId));
      if (resultIds.length === originalIds.size &&
          resultIds.every((id) => originalIds.has(id)) &&
          new Set(resultIds).size === originalIds.size) {
        sheetsOut.splice(0, sheetsOut.length, ...repacked);
      }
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
  onProgress?.(100);

  const toSheet = (s: MaxRectsSheet, width: number, height: number, offcutId?: string): NestedSheet => {
    const usedArea = s.placed.reduce((a, p) => a + (byId.has(p.pieceId) ? actualArea(byId.get(p.pieceId) as Piece) : p.width * p.height), 0);
    return {
      index: 0,
      materialIndex: 0,
      width,
      height,
      thickness: groupThickness,
      material: groupMaterial,
      items: hasContours ? s.placed : preserveGrainOrder(orientSheetItems(s.placed, width, height, origin, pieces), pieces, origin, sheet.gap),
      usedArea,
      usableArea: s.usableArea,
      utilization: (usedArea / s.usableArea) * 100,
      ...(offcutId ? { offcutId } : {}),
    };
  };
  const nested: NestedSheet[] = [
    ...offcutSheets.map((o) => toSheet(o.s, o.offcut.width, o.offcut.height, o.offcut.id)),
    ...sheetsOut.map((s) => toSheet(s, sheet.width, sheet.height)),
  ].map((s, i) => compactCommonLines({ ...s, index: i + 1, materialIndex: i + 1 }, byId, settings));

  return {
    sheets: nested,
    unplaced,
    totalPieces: nested.reduce((a, s) => a + s.items.length, 0),
    averageUtilization: nested.length ? nested.reduce((a, s) => a + s.utilization, 0) / nested.length : 0,
    createdAt: new Date().toISOString(),
  };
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
