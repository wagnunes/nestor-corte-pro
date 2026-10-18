/** Layout da visão 2D "Todas as chapas": uma faixa por material + espessura. */
import { NOT_INFORMED, type NestedSheet } from "./types";

export type Slot = { sheet: NestedSheet; index: number; x: number; y: number };
export type GroupBand = { key: string; title: string; x: number; y: number; width: number; count: number };

export const SHEET_GAP = 170;
export const SHEET_LABEL_HEIGHT = 120;
export const GROUP_LABEL_HEIGHT = 170;
const PAD = 60;

export function groupKey(s: NestedSheet) {
  return { material: s.material?.trim() || NOT_INFORMED, thickness: s.thickness ?? null };
}

export function layoutSheetsByMaterial(sheets: NestedSheet[], vw: number, vh: number) {
  if (!sheets.length) return { slots: [] as Slot[], groups: [] as GroupBand[], width: 0, height: 0 };
  const map = new Map<string, { material: string; thickness: number | null; items: { sheet: NestedSheet; index: number }[] }>();
  sheets.forEach((sheet, index) => {
    const g = groupKey(sheet);
    const k = `${g.material}\u0000${g.thickness ?? "N"}`;
    const e = map.get(k) ?? { ...g, items: [] };
    e.items.push({ sheet, index });
    map.set(k, e);
  });
  const groups = [...map.entries()].sort(([, a], [, b]) =>
    a.material.localeCompare(b.material) || (a.thickness ?? Infinity) - (b.thickness ?? Infinity));
  const maxCount = Math.max(...groups.map(([, g]) => g.items.length));
  let best: { slots: Slot[]; groups: GroupBand[]; width: number; height: number; fit: number } | null = null;
  for (let cols = 1; cols <= Math.min(maxCount, 8); cols++) {
    const slots: Slot[] = new Array(sheets.length);
    const bands: GroupBand[] = [];
    let y = PAD;
    let maxW = 0;
    for (const [key, g] of groups) {
      const thick = g.thickness !== null ? `${g.thickness} mm` : `espessura ${NOT_INFORMED}`;
      bands.push({ key, title: `${g.material} · ${thick} — ${g.items.length} chapa(s)`, x: PAD, y, width: 0, count: g.items.length });
      y += GROUP_LABEL_HEIGHT;
      for (let r = 0; r * cols < g.items.length; r++) {
        const row = g.items.slice(r * cols, r * cols + cols);
        const rowH = Math.max(...row.map((it) => it.sheet.height)) + SHEET_LABEL_HEIGHT;
        let x = PAD;
        for (const it of row) {
          slots[it.index] = { sheet: it.sheet, index: it.index, x, y: y + SHEET_LABEL_HEIGHT };
          x += it.sheet.width + SHEET_GAP;
        }
        maxW = Math.max(maxW, x - SHEET_GAP);
        y += rowH + SHEET_GAP;
      }
      y += SHEET_GAP / 2;
    }
    const width = maxW + PAD;
    const height = y + PAD;
    bands.forEach((b) => (b.width = maxW - PAD));
    const fit = Math.min((vw - 24) / width, (vh - 24) / height);
    if (!best || fit > best.fit) best = { slots, groups: bands, width, height, fit };
  }
  const { fit: _f, ...out } = best!;
  return out;
}
