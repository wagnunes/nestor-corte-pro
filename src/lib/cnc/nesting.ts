/**
 * nestingService — nesting por MaxRects (Best Short Side Fit) com suporte a
 * veio, rotação restrita, margem e GAP. Arquitetura preparada para substituição
 * por algoritmo industrial (interface NestingInput/NestingResult estável).
 */
import { checkCollision, type Rect } from "./geometry";
import { assignSheetMaterialIndexes } from "./sheet-naming";
import type { NestedSheet, NestingResult, Piece, PlacedPiece, ProjectSettings, Rotation } from "./types";
import { offcutKey, type Offcut } from "./offcuts";
import type { SheetOrigin } from "./coordinates";
import { specForThickness } from "./import-sheet";
import { actualArea, outerContour, shapesClear, shapeWithinSheet, throughCutouts } from "./nesting-shapes";

interface Instance {
  pieceId: string;
  code: string;
  copyIndex: number;
  width: number;
  height: number;
  allowRotation: boolean;
}

function allowedRotations(p: Piece, settings: ProjectSettings): Rotation[] {
  if (p.rotationLocked || !settings.allowRotation) return [0];
  // Veio definido permanece no eixo Y da chapa: rotações de 90°/270° são
  // proibidas (inverteriam o sentido do veio); 0°/180° preservam o eixo Y.
  if (p.grainDirection === "horizontal" || p.grainDirection === "vertical") return [0, 180];
  return [0, 90, 180, 270];
}

/**
 * Próxima rotação permitida na edição manual.
 * Peças com veio giram somente 180°, preservando o veio paralelo ao eixo Y.
 */
export function nextAllowedRotation(
  current: Rotation,
  piece: Piece,
  settings: ProjectSettings,
): Rotation {
  if (piece.rotationLocked || !settings.allowRotation) return current;
  const step = piece.grainDirection === "horizontal" || piece.grainDirection === "vertical" ? 180 : 90;
  return ((current + step) % 360) as Rotation;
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
    for (let i = 0; i < Math.max(1, Math.floor(p.quantity)); i++)
      list.push({
        pieceId: p.id,
        code: p.code,
        copyIndex: i + 1,
        width: p.width,
        height: p.height,
        allowRotation: rots.includes(90) || rots.includes(270),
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
    const pw = rotated ? inst.height : inst.width;
    const ph = rotated ? inst.width : inst.height;
    // O GAP separa peças entre si; não é exigido além da margem da chapa.
    const w = pw + this.gap > f.width + 1e-9 &&
      Math.abs(f.x + f.width - (this.usable.x + this.usable.width)) < 1e-6
      ? pw : pw + this.gap;
    const h = ph + this.gap > f.height + 1e-9 &&
      Math.abs(f.y + f.height - (this.usable.y + this.usable.height)) < 1e-6
      ? ph : ph + this.gap;
    if (w > f.width + 1e-9 || h > f.height + 1e-9) return null;
    const leftoverH = Math.abs(f.width - w);
    const leftoverV = Math.abs(f.height - h);
    return { short: Math.min(leftoverH, leftoverV), long: Math.max(leftoverH, leftoverV) };
  }

  tryPlace(inst: Instance): PlacedPiece | null {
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
      rotation: best.rotated ? 90 : 0,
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
    if (x + w > this.usable.x + this.usable.width + 1e-6 || y + h > this.usable.y + this.usable.height + 1e-6) return null;
    for (const p of this.placed) {
      if (checkCollision(rect, { x: p.x, y: p.y, width: p.width, height: p.height }, this.gap * 0.999)) return null;
    }
    const placed: PlacedPiece = {
      instanceId: `${inst.pieceId}#${inst.copyIndex}`,
      pieceId: inst.pieceId,
      code: inst.code,
      x, y,
      rotation: rotated ? 90 : 0,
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

type Heuristic = "BSSF" | "BLSF" | "BAF" | "BL";
type OrderedHeuristic = Heuristic | "CP";

/**
 * Empacotamento que respeita a ordem da fila: cada peça, na ordem dada, vai
 * para a melhor posição livre. Assim ordens diferentes geram layouts
 * diferentes e a busca local realmente explora alternativas. "CP" maximiza a
 * aresta de contato com bordas/peças vizinhas (blocos contínuos, sem ilhas).
 * Peças que não cabem ficam em `remaining` para a próxima chapa.
 */
function packSheetOrdered(remaining: Instance[], usable: Rect, gap: number, h: OrderedHeuristic): MaxRectsSheet {
  const s = new MaxRectsSheet(usable, gap);
  const rest: Instance[] = [];
  for (const inst of remaining) {
    let best: { x: number; y: number; rotated: boolean; key: number[] } | null = null;
    for (const rotated of inst.allowRotation ? [false, true] : [false]) {
      const pw = rotated ? inst.height : inst.width;
      const ph = rotated ? inst.width : inst.height;
      for (const f of s.free) {
        const w = pw + gap > f.width + 1e-9 &&
          Math.abs(f.x + f.width - (usable.x + usable.width)) < 1e-6 ? pw : pw + gap;
        const hh = ph + gap > f.height + 1e-9 &&
          Math.abs(f.y + f.height - (usable.y + usable.height)) < 1e-6 ? ph : ph + gap;
        if (w > f.width + 1e-9 || hh > f.height + 1e-9) continue;
        const key = h === "CP"
          ? [-s.contact(f.x, f.y, pw, ph), Math.min(f.width - w, f.height - hh), f.y, f.x]
          : scoreFor(h, f, w, hh);
        if (!best || lex(key, best.key) < 0) best = { x: f.x, y: f.y, rotated, key };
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
function packSheet(remaining: Instance[], usable: Rect, gap: number, h: Heuristic): MaxRectsSheet {
  const s = new MaxRectsSheet(usable, gap);
  for (;;) {
    let best: { idx: number; rotated: boolean; x: number; y: number; key: number[] } | null = null;
    for (let i = 0; i < remaining.length; i++) {
      const inst = remaining[i]!;
      for (const rotated of inst.allowRotation ? [false, true] : [false]) {
        const pw = rotated ? inst.height : inst.width;
        const ph = rotated ? inst.width : inst.height;
        for (const f of s.free) {
          const w = pw + gap > f.width + 1e-9 &&
            Math.abs(f.x + f.width - (usable.x + usable.width)) < 1e-6 ? pw : pw + gap;
          const hh = ph + gap > f.height + 1e-9 &&
            Math.abs(f.y + f.height - (usable.y + usable.height)) < 1e-6 ? ph : ph + gap;
          if (w > f.width + 1e-9 || hh > f.height + 1e-9) continue;
          const key = scoreFor(h, f, w, hh);
          if (!best || lex(key, best.key) < 0) best = { idx: i, rotated, x: f.x, y: f.y, key };
        }
      }
    }
    if (!best) break;
    const inst = remaining[best.idx]!;
    // Respeita a posição e a rotação selecionadas por CADA heurística.
    // Antes tryPlace() recalculava a posição por BSSF, anulando BLSF/BAF/BL.
    const placed = s.placeAt(inst, best.x, best.y, best.rotated);
    if (!placed) break;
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
];

const HEURISTICS: Heuristic[] = ["BSSF", "BLSF", "BAF", "BL"];

/** Chave de agrupamento: peças de espessuras (ou materiais) diferentes nunca dividem a mesma chapa. */
function groupKey(p: Piece, settings: ProjectSettings): string {
  const th = p.thickness ?? settings.sheet.thickness;
  const mat = (p.material || settings.sheet.material || "").trim().toUpperCase();
  return `${th === null ? "NA" : th.toFixed(2)}|${mat}`;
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
    const canRotate = piece && !piece.rotationLocked;
    return {
      ...item,
      x: origin === "br" || origin === "tr" ? width - item.x - item.width : item.x,
      y: origin === "tl" || origin === "tr" ? height - item.y - item.height : item.y,
      rotation: origin === "tr" && canRotate ? ((item.rotation + 180) % 360) as Rotation : item.rotation,
    };
  });
}

/** Candidate corners from real contour vertices (with GAP offsets so parts can
 *  nest into concave L/U notches and along curves), complemented by a bounded
 *  grid for openings whose walls do not align with bounding rectangles. */
function contourCandidates(
  items: PlacedPiece[],
  byId: Map<string, Piece>,
  usable: Rect,
  inst: Instance,
  origin: SheetOrigin,
  gap: number,
  rotation: Rotation,
) {
  const right = origin === "br" || origin === "tr";
  const top = origin === "tl" || origin === "tr";
  const baseX = right ? usable.x + usable.width - inst.width : usable.x;
  const baseY = top ? usable.y + usable.height - inst.height : usable.y;
  const xs = new Set<number>([baseX]);
  const ys = new Set<number>([baseY]);
  const round = (v: number) => Math.round(v * 1000) / 1000;
  const sample = (pts: { x: number; y: number }[], max = 16) =>
    pts.filter((_, i) => i % Math.max(1, Math.ceil(pts.length / max)) === 0).slice(0, max);

  const moving = byId.get(inst.pieceId);
  const movingPoints = moving ? sample(outerContour(moving, {
    instanceId: "contact-template", pieceId: inst.pieceId, code: inst.code,
    x: 0, y: 0, rotation, width: inst.width, height: inst.height, copyIndex: inst.copyIndex,
  })) : [];

  for (const item of items) {
    const piece = byId.get(item.pieceId);
    if (!piece) continue;
    const pts = outerContour(piece, item);
    // Referências originais pelos limites da caixa, necessárias ao encaixe de retângulos.
    for (const p of sample(pts, 32)) {
      for (const x of [p.x, p.x + gap, p.x - inst.width, p.x - inst.width - gap]) xs.add(round(x));
      for (const y of [p.y, p.y + gap, p.y - inst.height, p.y - inst.height - gap]) ys.add(round(y));
    }
    // Candidatos por contato de VÉRTICES REAIS (inspirado em NFP):
    // alinha quinas das peças, inclusive reentrâncias L/U e perfis curvos.
    // O Clipper/shapesClear segue sendo a autoridade para a folga real.
    // Mantém a geometria original e TODAS as rotações permitidas.
    for (const p of sample(pts, 16)) {
      for (const q of movingPoints) {
        for (const distance of [-gap, gap]) {
          xs.add(round(p.x - q.x + distance));
          ys.add(round(p.y - q.y + distance));
        }
      }
    }
  }
  const inX = (x: number) => x >= usable.x - 1e-6 && x + inst.width <= usable.x + usable.width + 1e-6;
  const inY = (y: number) => y >= usable.y - 1e-6 && y + inst.height <= usable.y + usable.height + 1e-6;
  const exactX = [...xs].filter(inX), exactY = [...ys].filter(inY);
  const grid = Math.max(30, Math.min(inst.width, inst.height) / 3);
  const gx: number[] = [], gy: number[] = [];
  if (items.length) {
    for (let x = usable.x; x <= usable.x + usable.width - inst.width; x += grid) gx.push(round(x));
    for (let y = usable.y; y <= usable.y + usable.height - inst.height; y += grid) gy.push(round(y));
  }
  // Os vértices de curvas podem gerar milhares de contatos. Limite real de
  // candidatos, combinando proximidade à origem com distribuição na chapa.
  const merge = (exact: number[], fallback: number[], desc: boolean) => {
    const sort = (a: number, b: number) => desc ? b - a : a - b;
    const preferred = [...new Set(exact)].sort(sort);
    if (preferred.length <= 80) {
      return [...new Set([...preferred, ...fallback])].sort(sort).slice(0, 80);
    }
    const near = preferred.slice(0, 40);
    const spread: number[] = [];
    for (let i = 0; i < 40; i++) spread.push(preferred[Math.round(i * (preferred.length - 1) / 39)]!);
    return [...new Set([...near, ...spread])].sort(sort).slice(0, 80);
  };
  return { orderedX: merge(exactX, gx, right), orderedY: merge(exactY, gy, top) };
}

function fillByContour(remaining: Instance[], placed: PlacedPiece[], usable: Rect, settings: ProjectSettings, byId: Map<string, Piece>, origin: SheetOrigin, budgetMs = 4000): PlacedPiece[] {
  const deadline = Date.now() + budgetMs;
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
      const { orderedX, orderedY } = contourCandidates(out, byId, usable, candidateInst, origin, gap, rotation);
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


/**
 * Reavalia o conteúdo das últimas chapas pela geometria real. No modo com
 * contornos, o consolidador retangular era pulado inteiramente; agora tenta
 * realocar peças em recortes e reentrâncias nas chapas anteriores.
 *
 * Transação local: as posições anteriores não são modificadas enquanto a
 * candidata não passar por shapeWithinSheet/shapesClear dentro de fillByContour.
 * Mesmo uma consolidação parcial aumenta a sobra contígua da última chapa.
 */
function consolidateContourSheets(
  sheets: MaxRectsSheet[],
  byId: Map<string, Piece>,
  usable: Rect,
  settings: ProjectSettings,
  origin: SheetOrigin,
): void {
  if (sheets.length < 2) return;
  for (let pass = 0; pass < 2 && sheets.length > 1; pass++) {
    const last = sheets[sheets.length - 1]!;
    const remaining: Instance[] = last.placed.map((item) => {
      const p = byId.get(item.pieceId)!;
      return {
        pieceId: item.pieceId, code: item.code, copyIndex: item.copyIndex,
        width: p.width ?? item.width, height: p.height ?? item.height,
        allowRotation: allowedRotations(p, settings).some((rot) => rot === 90 || rot === 270),
      };
    }).filter((inst) => byId.has(inst.pieceId));
    if (remaining.length !== last.placed.length || !remaining.length) break;
    const earlier = sheets.slice(0, -1).map((sheet) => [...sheet.placed]);
    const maxCandidates = Math.min(earlier.length, 6);
    // Orçamento explícito para não congelar o navegador em projetos grandes.
    for (let i = 0; i < maxCandidates && remaining.length; i++) {
      if (earlier[i]!.length > 120) continue;
      earlier[i] = fillByContour(remaining, earlier[i]!, usable, settings, byId, origin, 450);
    }
    const leftovers = new Set(remaining.map((inst) => `${inst.pieceId}#${inst.copyIndex}`));
    const moved = last.placed.filter((p) => !leftovers.has(p.instanceId));
    if (!moved.length) break;
    for (let i = 0; i < earlier.length; i++) sheets[i]!.placed = earlier[i]!;
    last.placed = last.placed.filter((p) => leftovers.has(p.instanceId));
    if (!last.placed.length) sheets.pop();
  }
}

export interface NestingOptions {
  /** Busca local adicional após as 20 combinações (mais aproveitamento). */
  advanced?: boolean;
  /** Tempo máximo total da busca avançada (ms). */
  timeLimitMs?: number;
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

export function runNesting(
  pieces: Piece[],
  settings: ProjectSettings,
  onProgress?: (pct: number) => void,
  offcuts: Offcut[] = [],
  options: NestingOptions = {},
): NestingResult {
  // Agrupa por espessura + material e roda o otimizador em cada grupo separadamente.
  const groups = new Map<string, Piece[]>();
  for (const p of pieces) {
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
    unplaced: partials.flatMap((r) => r.unplaced),
    totalPieces: namedSheets.reduce((a, s) => a + s.items.length, 0),
    // Média ponderada pela área útil: uma sobra pequena não tem o mesmo
    // peso de uma chapa inteira de 1840×2740 mm.
    averageUtilization: namedSheets.length
      ? namedSheets.reduce((sum, s) => sum + s.usedArea, 0) /
        Math.max(1, namedSheets.reduce((sum, s) => sum + s.usableArea, 0)) * 100
      : 0,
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
  const byId = new Map(pieces.map((p) => [p.id, p]));
  // Cache da área de material, incluindo recortes internos passantes:
  // dezenas de milhares de layouts de busca usam este valor.
  const pieceAreas = new Map(pieces.map((p) => [p.id, actualArea(p, settings)]));
  // Um recorte passante (inclusive furo grande) também pode abrigar peças:
  // não ativa a busca cara para rebaixos cegos ou operações da Face B.
  const hasContours = pieces.some((p) => (p.contour?.length ?? 0) >= 3 ||
    (p.operations.some((op) => op.face !== "BOTTOM" &&
      (op.type === "INNER_CUT" || op.type === "RECESS" ||
        (op.diameter !== null && op.diameter > 35.05))) &&
      throughCutouts(p, settings).length > 0));
  const origin = settings.cnc?.sheetOrigin ?? "bl";

  // Peças que não caberiam em nenhuma chapa (nem rotacionadas) → registradas antes.
  const impossible: NestingResult["unplaced"] = [];
  let feasible: Instance[] = [];
  for (const inst of list) {
    const fits =
      (inst.width <= usable.width + 1e-9 && inst.height <= usable.height + 1e-9) ||
      (inst.allowRotation && inst.height <= usable.width + 1e-9 && inst.width <= usable.height + 1e-9);
    if (fits) feasible.push(inst);
    else
      impossible.push({
        pieceId: inst.pieceId,
        code: inst.code,
        reason: `Não cabe na área útil ${usable.width} × ${usable.height} mm`,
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
    // Não repetir apenas o encaixe global: a ordenação da fila influencia
    // os layouts ordenados, sobretudo quando há retalhos estreitos.
    let best: { s: MaxRectsSheet; rest: Instance[]; used: number; count: number } | null = null;
    for (const sorter of SORTERS) {
      for (const h of HEURISTICS) {
        for (const ordered of [false, true]) {
          const rest = [...feasible].sort(sorter);
          const s = ordered
            ? packSheetOrdered(rest, ou, sheet.gap, h)
            : packSheet(rest, ou, sheet.gap, h);
          const used = s.placed.reduce((a, p) => a + p.width * p.height, 0);
          if (s.placed.length && (!best || used > best.used + 1e-6 ||
              (Math.abs(used - best.used) <= 1e-6 && s.placed.length > best.count)))
            best = { s, rest, used, count: s.placed.length };
        }
      }
      // Heurística de contato só existe no empacotador ordenado.
      const rest = [...feasible].sort(sorter);
      const s = packSheetOrdered(rest, ou, sheet.gap, "CP");
      const used = s.placed.reduce((a, p) => a + p.width * p.height, 0);
      if (s.placed.length && (!best || used > best.used + 1e-6 ||
          (Math.abs(used - best.used) <= 1e-6 && s.placed.length > best.count)))
        best = { s, rest, used, count: s.placed.length };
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
  const ORDERED_H: OrderedHeuristic[] = ["CP", ...HEURISTICS];
  const packAll = (order: Instance[], h: OrderedHeuristic, ordered = true) => {
    const remaining = [...order];
    const sheets: MaxRectsSheet[] = [];
    let guard = 0;
    while (remaining.length && guard++ < 5000) {
      const s = ordered || h === "CP"
        ? packSheetOrdered(remaining, usable, sheet.gap, h)
        : packSheet(remaining, usable, sheet.gap, h);
      if (!s.placed.length) break;
      sheets.push(s);
    }
    const area = (s: MaxRectsSheet) => s.placed.reduce((b, p) =>
      b + (pieceAreas.get(p.pieceId) ?? p.width * p.height), 0);
    const totalUsed = sheets.reduce((a, s) => a + area(s), 0);
    const placedCount = sheets.reduce((a, s) => a + s.placed.length, 0);
    const last = sheets[sheets.length - 1];
    // menos peças perdidas → menos chapas → última chapa mais vazia (sobra maior) → mais área
    return { sheets, key: [feasible.length - placedCount, sheets.length, last ? area(last) : 0, -totalUsed] };
  };
  const combos = SORTERS.length * (HEURISTICS.length + ORDERED_H.length);
  let done = 0;

  const advanced = !!options.advanced && feasible.length > 2;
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
        bestH = ordered ? h : "CP";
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
      const r = packAll(cand, h);
      if (lex(r.key, bestKey) <= 0) {
        if (lex(r.key, bestKey) < 0) { bestSheets = r.sheets; bestKey = r.key; bestH = h; }
        order = cand;
      }
      if (iter % 10 === 0) onProgress?.(40 + Math.round(Math.min(1, (Date.now() - t0) / limit) * 60));
    }
  }

  const sheetsOut = bestSheets ?? [];
  if (!hasContours) consolidateLastSheets(sheetsOut, byId, settings);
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
    consolidateContourSheets(sheetsOut, byId, usable, settings, origin);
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
    const usedArea = s.placed.reduce((a, p) => a + (pieceAreas.get(p.pieceId) ?? p.width * p.height), 0);
    return {
      index: 0,
      materialIndex: 0,
      width,
      height,
      thickness: groupThickness,
      material: groupMaterial,
      items: hasContours ? s.placed : orientSheetItems(s.placed, width, height, origin, pieces),
      usedArea,
      usableArea: s.usableArea,
      utilization: (usedArea / s.usableArea) * 100,
      ...(offcutId ? { offcutId } : {}),
    };
  };
  const nested: NestedSheet[] = [
    ...offcutSheets.map((o) => toSheet(o.s, o.offcut.width, o.offcut.height, o.offcut.id)),
    ...sheetsOut.map((s) => toSheet(s, sheet.width, sheet.height)),
  ].map((s, i) => ({ ...s, index: i + 1, materialIndex: i + 1 }));

  return {
    sheets: nested,
    unplaced,
    totalPieces: nested.reduce((a, s) => a + s.items.length, 0),
    averageUtilization: nested.length
      ? nested.reduce((sum, s) => sum + s.usedArea, 0) /
        Math.max(1, nested.reduce((sum, s) => sum + s.usableArea, 0)) * 100
      : 0,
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
      const base: Instance = {
        pieceId: item.pieceId, code: item.code, copyIndex: item.copyIndex,
        width: item.rotation % 180 === 0 ? item.width : item.height,
        height: item.rotation % 180 === 0 ? item.height : item.width,
        allowRotation: rots.includes(90) || rots.includes(270),
      };
      for (let k = 0; k < sheets.length - 1; k++) {
        if (sheets[k]!.tryPlace(base)) {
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
