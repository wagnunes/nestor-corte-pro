/**
 * Nestor Corte Pro — OTIMIZAÇÃO EXCLUSIVA PARA SECCIONADORAS.
 * Plano guilhotinado em 2 etapas: separar faixas (cortes de ponta a ponta)
 * e cortar comprimentos dentro de cada faixa. NÃO gera código de máquina.
 * Este motor nunca modifica runNesting, F4G, TAP, DXF, nem operações CNC.
 */
import type { Piece, ProjectSettings, Rotation } from "./types";
import { permittedGrainRotations } from "./material-grain";
import { grainGroupsOf, grainGroupErrors } from "./grain-groups";

export type SawDirection = "X" | "Y";
export type SawPreference = "AUTO" | SawDirection;
export interface SawSettings {
  width: number;
  height: number;
  margin: number;
  /** Refilos independentes por eixo; ausentes preservam o modo legado simétrico. */
  marginX?: number;
  marginY?: number;
  kerf: number;
  direction: SawPreference;
  minOffcutSide: number;
}
export interface SawPlaced {
  instanceId: string;
  pieceId: string;
  code: string;
  copyIndex: number;
  x: number; y: number; width: number; height: number;
  rotation: 0 | 90;
  strip: number;
}
export interface SawOffcut {
  x: number; y: number; width: number; height: number;
}
export interface SawStrip {
  index: number; x: number; y: number; width: number; height: number;
  items: SawPlaced[];
}
export interface SawCut {
  stage: 1 | 2;
  order: number;
  axis: SawDirection;
  position: number;
  from: number;
  to: number;
  kerf: number;
  strip: number | null;
}
export interface SawSheet {
  index: number;
  material: string;
  thickness: number;
  width: number;
  height: number;
  direction: SawDirection;
  strips: SawStrip[];
  items: SawPlaced[];
  cuts: SawCut[];
  offcuts: SawOffcut[];
  utilization: number;
}
export interface SawUnplaced {
  pieceId: string; code: string; quantity: number; reason: string;
}
export interface SawPlan {
  kind: "NESTOR_SECCIONADORA_2_ETAPAS";
  settings: SawSettings;
  sheets: SawSheet[];
  unplaced: SawUnplaced[];
  totalPieces: number;
  totalRequested: number;
  utilization: number;
  /** Alertas informativos sobre usinagens e pré-refilo, sem conversão CNC. */
  warnings: string[];
}
interface Item {
  piece: Piece; copyIndex: number; opts: Array<{ width: number; height: number; rotation: 0 | 90 }>;
}
interface WorkingStrip {
  breadth: number; start: number; used: number; items: SawPlaced[];
}
interface WorkingSheet {
  material: string; thickness: number;
  direction: SawDirection;
  used: number; strips: WorkingStrip[];
}
const EPS = 1e-6;
const finitePositive = (v: number) => Number.isFinite(v) && v > 0;
const keyOf = (p: Piece) => `${p.material.trim().toUpperCase()}|${p.thickness?.toFixed(2) ?? "?"}`;
const dims = (item: Item, direction: SawDirection) => item.opts.map((o) => ({
  ...o,
  breadth: direction === "X" ? o.width : o.height,
  length: direction === "X" ? o.height : o.width,
}));
const tag = (i: Item) => `${i.piece.id}#${i.copyIndex}`;

export function validateSawSettings(s: SawSettings): string | null {
  if (!finitePositive(s.width) || !finitePositive(s.height) || s.width > 10000 || s.height > 10000)
    return "Informe dimensões de chapa positivas e de até 10.000 mm.";
  const mx = s.marginX ?? s.margin, my = s.marginY ?? s.margin;
  if (![s.margin, mx, my].every((v) => Number.isFinite(v) && v >= 0 && v <= 100) ||
      s.width - 2 * mx <= 0 || s.height - 2 * my <= 0)
    return "Margem de pré-refilo inválida para esta chapa.";
  if (!finitePositive(s.kerf) || s.kerf > 20)
    return "Informe a largura real da serra (maior que zero, até 20 mm).";
  if (!Number.isFinite(s.minOffcutSide) || s.minOffcutSide < 0 || s.minOffcutSide > 2000)
    return "Lado mínimo de sobra inválido.";
  if (!["AUTO", "X", "Y"].includes(s.direction)) return "Orientação de corte inválida.";
  return null;
}

function asItems(p: Piece, settings: ProjectSettings): Item[] | SawUnplaced {
  const q = p.quantity;
  const reason = !finitePositive(p.width ?? 0) || !finitePositive(p.height ?? 0)
    ? "Comprimento ou largura ausente/inválido."
    : p.thickness === null || !finitePositive(p.thickness)
      ? "Espessura não informada."
      : !p.material.trim() || p.material.trim().toUpperCase() === "NÃO INFORMADO"
        ? "Material não informado."
        : !Number.isInteger(q) || q < 1 || q > 10000
          ? "Quantidade inválida."
          : (p.contour?.length ?? 0) >= 3
            ? "Contorno orgânico não é fabricável por cortes guilhotinados em duas etapas."
            : null;
  if (reason) return { pieceId: p.id, code: p.code, quantity: Math.max(1, Number.isFinite(q) ? q : 1), reason };
  const raw = permittedGrainRotations(p, settings);
  const rots = [...new Set(raw.map((v) => (v === 180 ? 0 : v === 270 ? 90 : v) as 0 | 90))];
  if (!rots.length)
    return { pieceId: p.id, code: p.code, quantity: q, reason: "Veio ou bloqueio de rotação incompatível." };
  const opts = rots.map((r) => ({
    rotation: r, width: r === 90 ? p.height! : p.width!, height: r === 90 ? p.width! : p.height!,
  }));
  return Array.from({ length: q }, (_, n) => ({ piece: p, copyIndex: n + 1, opts }));
}

function placeInStrip(w: WorkingSheet, strip: WorkingStrip, item: Item,
  option: ReturnType<typeof dims>[number], s: SawSettings): void {
  const pos = strip.used + (strip.items.length ? s.kerf : 0);
  const start = strip.start;
  const x = (s.marginX ?? s.margin) + (w.direction === "X" ? start : pos);
  const y = (s.marginY ?? s.margin) + (w.direction === "X" ? pos : start);
  strip.items.push({
    instanceId: tag(item), pieceId: item.piece.id, code: item.piece.code, copyIndex: item.copyIndex,
    x, y, width: option.width, height: option.height, rotation: option.rotation,
    strip: w.strips.indexOf(strip) + 1,
  });
  strip.used = pos + option.length;
}

function addStrip(w: WorkingSheet, breadth: number, maxBreadth: number, kerf: number): WorkingStrip | null {
  const start = w.used + (w.strips.length ? kerf : 0);
  if (start + breadth > maxBreadth + EPS) return null;
  const strip: WorkingStrip = { breadth, start, used: 0, items: [] };
  w.strips.push(strip);
  w.used = start + breadth;
  return strip;
}

function finish(w: WorkingSheet, s: SawSettings, index: number): SawSheet {
  const mx = s.marginX ?? s.margin, my = s.marginY ?? s.margin;
  const len = w.direction === "X" ? s.height - 2 * my : s.width - 2 * mx;
  const maxBreadth = w.direction === "X" ? s.width - 2 * mx : s.height - 2 * my;
  const strips: SawStrip[] = w.strips.map((strip, i) => ({
    index: i + 1,
    x: mx + (w.direction === "X" ? strip.start : 0),
    y: my + (w.direction === "X" ? 0 : strip.start),
    width: w.direction === "X" ? strip.breadth : len,
    height: w.direction === "X" ? len : strip.breadth,
    items: strip.items,
  }));
  const items = strips.flatMap((strip) => strip.items);
  const cuts: SawCut[] = [];
  const pushCut = (stage: 1 | 2, axis: SawDirection, position: number,
    from: number, to: number, strip: number | null) => {
    cuts.push({ stage, order: cuts.length + 1, axis, position, from, to, kerf: s.kerf, strip });
  };
  // Stage 1: rip full strips, stage 2: cross-cut only the isolated strip.
  for (const strip of strips) {
    const edge = w.direction === "X" ? strip.x + strip.width : strip.y + strip.height;
    const limit = w.direction === "X" ? s.width - mx : s.height - my;
    if (limit - edge >= s.kerf - EPS) {
      pushCut(1, w.direction, edge, w.direction === "X" ? my : mx,
        w.direction === "X" ? s.height - my : s.width - mx, null);
    }
  }
  for (const strip of strips) {
    const end = w.direction === "X" ? strip.y + strip.height : strip.x + strip.width;
    for (const item of strip.items) {
      const edge = w.direction === "X" ? item.y + item.height : item.x + item.width;
      if (end - edge >= s.kerf - EPS)
        pushCut(2, w.direction === "X" ? "Y" : "X", edge,
          w.direction === "X" ? strip.x : strip.y,
          w.direction === "X" ? strip.x + strip.width : strip.y + strip.height,
          strip.index);
    }
  }
  const offcuts: SawOffcut[] = [];
  const addOffcut = (x: number, y: number, width: number, height: number) => {
    if (width + EPS >= s.minOffcutSide && height + EPS >= s.minOffcutSide &&
        width > EPS && height > EPS) offcuts.push({ x, y, width, height });
  };
  for (const strip of w.strips) {
    const start = strip.used + (strip.items.length ? s.kerf : 0);
    const remaining = len - start;
    if (w.direction === "X")
      addOffcut(mx + strip.start, my + start, strip.breadth, remaining);
    else addOffcut(mx + start, my + strip.start, remaining, strip.breadth);
  }
  const restStart = w.used + (w.strips.length ? s.kerf : 0);
  if (w.direction === "X")
    addOffcut(mx + restStart, my, maxBreadth - restStart, len);
  else addOffcut(mx, my + restStart, len, maxBreadth - restStart);
  const area = items.reduce((sum, item) => sum + item.width * item.height, 0);
  const usableArea = (s.width - 2 * mx) * (s.height - 2 * my);
  return {
    index, material: w.material, thickness: w.thickness, width: s.width, height: s.height,
    direction: w.direction, strips, items, cuts, offcuts,
    utilization: usableArea > 0 ? (area / usableArea) * 100 : 0,
  };
}

function candidate(pieces: Piece[], settings: ProjectSettings, s: SawSettings,
  direction: SawDirection, sortBy: "AREA" | "LONG" | "WIDTH"): SawPlan {
  const errors: SawUnplaced[] = [];
  const grainErrors = grainGroupErrors(pieces, settings);
  const seen = new Set<string>();
  const source = new Map<string, Item[]>();
  for (const p of pieces) {
    const items = asItems(p, settings);
    if (!Array.isArray(items)) { errors.push(items); continue; }
    source.set(p.id, items);
  }
  // Agrupamentos de veio ficam indivisíveis. Somente a orientação X pode
  // preservar a sequência esquerda→direita (mesma chapa, faixas adjacentes).
  const groups = grainGroupsOf(pieces);
  for (const group of groups) {
    const reason = group.pieces.map((p) => grainErrors.get(p.id)).find(Boolean);
    if (reason) {
      for (const member of group.pieces) {
        seen.add(member.id);
        if (!errors.some((u) => u.pieceId === member.id))
          errors.push({ pieceId: member.id, code: member.code, quantity: member.quantity, reason });
      }
    }
  }
  const batches = new Map<string, Piece[]>();
  for (const p of pieces) {
    if (seen.has(p.id) || !source.has(p.id)) continue;
    const key = keyOf(p);
    batches.set(key, [...(batches.get(key) ?? []), p]);
  }
  const all: SawSheet[] = [];
  for (const batch of batches.values()) {
    const material = batch[0]!.material;
    const thickness = batch[0]!.thickness!;
    const sheets: WorkingSheet[] = [];
    const newSheet = (): WorkingSheet => {
      const result: WorkingSheet = { material, thickness, direction, used: 0, strips: [] };
      sheets.push(result);
      return result;
    };
    const mx = s.marginX ?? s.margin, my = s.marginY ?? s.margin;
    const maxBreadth = direction === "X" ? s.width - 2 * mx : s.height - 2 * my;
    const maxLength = direction === "X" ? s.height - 2 * my : s.width - 2 * mx;
    const groupsHere = groups.filter((g) =>
      g.pieces.length >= 2 && g.pieces.every((p) => batch.includes(p)));
    for (const group of groupsHere) {
      group.pieces.forEach((p) => seen.add(p.id));
      const entries = group.pieces.map((p) => source.get(p.id)?.[0]).filter((v): v is Item => !!v);
      const options = entries.map((i) => dims(i, direction)[0]!);
      const totalBreadth = options.reduce((n, o) => n + o.breadth, 0) + (options.length - 1) * s.kerf;
      const fits = direction === "X" && entries.length === group.pieces.length &&
        totalBreadth <= maxBreadth + EPS && options.every((o) => o.length <= maxLength + EPS);
      if (!fits) {
        for (const piece of group.pieces)
          errors.push({ pieceId: piece.id, code: piece.code, quantity: 1,
            reason: "Grupo de veio não cabe inteiro em faixas adjacentes na chapa (orientação X)." });
        continue;
      }
      let sheet = sheets.find((sh) => sh.used + (sh.strips.length ? s.kerf : 0) + totalBreadth <= maxBreadth + EPS);
      if (!sheet) sheet = newSheet();
      for (let i = 0; i < entries.length; i++) {
        const strip = addStrip(sheet, options[i]!.breadth, maxBreadth, s.kerf)!;
        placeInStrip(sheet, strip, entries[i]!, options[i]!, s);
      }
    }
    const singles = batch.filter((p) => !seen.has(p.id))
      .flatMap((p) => source.get(p.id) ?? []);
    const score = (i: Item) => {
      const o = dims(i, direction)[0]!;
      return sortBy === "AREA" ? o.width * o.height : sortBy === "LONG" ? o.length : o.breadth;
    };
    singles.sort((a, b) => score(b) - score(a) || a.piece.code.localeCompare(b.piece.code) || a.copyIndex - b.copyIndex);
    for (const item of singles) {
      const opts = dims(item, direction);
      if (!opts.some((opt) => opt.breadth <= maxBreadth + EPS && opt.length <= maxLength + EPS)) {
        errors.push({ pieceId: item.piece.id, code: item.piece.code, quantity: 1,
          reason: "Não cabe na área útil da chapa, respeitando o sentido do veio." });
        continue;
      }
      let choice: { sheet: WorkingSheet; strip: WorkingStrip; option: typeof opts[number]; remainder: number } | null = null;
      // Preencher faixas existentes apenas com peças da MESMA largura; duas etapas físicas.
      for (const sheet of sheets) for (const strip of sheet.strips) for (const opt of opts) {
        if (Math.abs(strip.breadth - opt.breadth) > EPS) continue;
        const next = strip.used + (strip.items.length ? s.kerf : 0) + opt.length;
        if (next > maxLength + EPS) continue;
        const remainder = maxLength - next;
        if (!choice || remainder < choice.remainder - EPS) choice = { sheet, strip, option: opt, remainder };
      }
      if (choice) { placeInStrip(choice.sheet, choice.strip, item, choice.option, s); continue; }
      let created = false;
      for (const sheet of sheets) {
        for (const option of opts) {
          if (option.length > maxLength + EPS) continue;
          const strip = addStrip(sheet, option.breadth, maxBreadth, s.kerf);
          if (!strip) continue;
          placeInStrip(sheet, strip, item, option, s);
          created = true; break;
        }
        if (created) break;
      }
      if (!created) {
        const sheet = newSheet();
        const opt = opts.find((o) => o.breadth <= maxBreadth + EPS && o.length <= maxLength + EPS)!;
        const strip = addStrip(sheet, opt.breadth, maxBreadth, s.kerf)!;
        placeInStrip(sheet, strip, item, opt, s);
      }
    }
    for (const w of sheets) if (w.strips.length) all.push(finish(w, s, all.length + 1));
  }
  const warnings: string[] = [];
  if ((s.marginX ?? s.margin) > 0 || (s.marginY ?? s.margin) > 0)
    warnings.push(`Pré-refilo X: ${s.marginX ?? s.margin} mm/lado; Y: ${s.marginY ?? s.margin} mm/lado. Execute antes da sequência; não está incluído nos cortes listados.`);
  const machining = pieces.filter((p) => p.operations.length > 0).length;
  if (machining) warnings.push(`${machining} peça(s) têm usinagens: a seccionadora produz SOMENTE cortes externos retos. Furos, canais e rebaixos devem seguir para uma operação CNC independente.`);
  if (groups.length && s.direction === "Y") warnings.push("A orientação das faixas foi ajustada de Y para X para preservar os grupos de veio.");
  const totalPieces = all.reduce((n, sheet) => n + sheet.items.length, 0);
  const area = all.reduce((n, sheet) => n + sheet.items.reduce((z, p) => z + p.width * p.height, 0), 0);
  const capacity = all.length * (s.width - 2 * (s.marginX ?? s.margin)) *
    (s.height - 2 * (s.marginY ?? s.margin));
  return {
    kind: "NESTOR_SECCIONADORA_2_ETAPAS", settings: { ...s },
    sheets: all, unplaced: errors, totalPieces,
    totalRequested: pieces.reduce((n, p) => n + Math.max(0, Number.isFinite(p.quantity) ? p.quantity : 0), 0),
    utilization: capacity > 0 ? (area / capacity) * 100 : 0,
    warnings,
  };
}

export function optimizeSeccionadora(pieces: Piece[], settings: ProjectSettings, s: SawSettings): SawPlan {
  const invalid = validateSawSettings(s);
  if (invalid) throw new Error(invalid);
  if (!pieces.length) throw new Error("Importe peças antes de otimizar para seccionadora.");
  // Grupos alinhados em X devem ficar adjacentes e nunca ser repartidos.
  const hasGrainGroups = pieces.some((p) => p.grainGroup);
  const directions: SawDirection[] = hasGrainGroups ? ["X"]
    : s.direction === "AUTO" ? ["X", "Y"] : [s.direction];
  const candidates = directions.flatMap((axis) =>
    (["AREA", "LONG", "WIDTH"] as const).map((sort) => candidate(pieces, settings, s, axis, sort)));
  return candidates.sort((a, b) =>
    a.unplaced.reduce((n, p) => n + p.quantity, 0) - b.unplaced.reduce((n, p) => n + p.quantity, 0) ||
    a.sheets.length - b.sheets.length || b.utilization - a.utilization ||
    a.sheets.reduce((n, sh) => n + sh.cuts.length, 0) - b.sheets.reduce((n, sh) => n + sh.cuts.length, 0))[0]!;
}
