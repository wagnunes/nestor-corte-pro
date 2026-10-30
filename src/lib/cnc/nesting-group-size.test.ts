import { describe, expect, it } from "vitest";
import { runNesting } from "./nesting";
import type { Piece, PlacedPiece, ProjectSettings } from "./types";

const piece = (id: string, w: number, h: number, qty: number, material = "MDF"): Piece =>
  ({ id, code: id, name: id, width: w, height: h, thickness: 18, quantity: qty, material, grain: "NONE", operations: [], edges: {} } as unknown as Piece);
const base = { sheet: { width: 2740, height: 1840, thickness: 18, margin: 10, gap: 12, material: "MDF" }, allowRotation: true, grainMandatory: false } as unknown as ProjectSettings;
const lot = () => [piece("A", 400, 300, 6), piece("B", 700, 150, 5), piece("C", 250, 250, 4), piece("D", 900, 500, 2)];

/** Cada peça agrupada encosta (a 1 GAP) em outra do mesmo tamanho. */
function touchesTwin(it: PlacedPiece, all: PlacedPiece[], gap: number) {
  return all.some((o) => o !== it && o.pieceId === it.pieceId && (
    (Math.abs(o.x - (it.x + it.width + gap)) < 0.01 || Math.abs(it.x - (o.x + o.width + gap)) < 0.01) && o.y < it.y + it.height && it.y < o.y + o.height ||
    (Math.abs(o.y - (it.y + it.height + gap)) < 0.01 || Math.abs(it.y - (o.y + o.height + gap)) < 0.01) && o.x < it.x + it.width && it.x < o.x + o.width));
}

describe("agrupar peças do mesmo tamanho", () => {
  it("no material marcado, cópias iguais ficam lado a lado com o GAP", () => {
    const r = runNesting(lot(), { ...base, groupSameSizeMaterials: ["mdf"] });
    const items = r.sheets.flatMap((s) => s.items);
    expect(items).toHaveLength(17);
    for (const it of items) expect(touchesTwin(it, items, 12)).toBe(true);
  });

  it("material não marcado mantém o resultado de hoje", () => {
    const a = runNesting(lot(), base);
    const b = runNesting(lot(), { ...base, groupSameSizeMaterials: ["OUTRO"] });
    expect(b.sheets.map((s) => s.items.map((i) => [i.pieceId, i.x, i.y]))).toEqual(a.sheets.map((s) => s.items.map((i) => [i.pieceId, i.x, i.y])));
  });

  it("nenhuma peça fica de fora quando o bloco excede a chapa", () => {
    const r = runNesting([piece("G", 1200, 800, 9)], { ...base, groupSameSizeMaterials: ["MDF"] });
    expect(r.unplaced).toHaveLength(0);
    expect(r.totalPieces).toBe(9);
  });
});
