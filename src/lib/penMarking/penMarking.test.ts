import { describe, expect, it } from "vitest";
import { buildLabels } from "../cnc/labels";
import type { NestingResult, Piece, Project } from "../cnc/types";
import { DEFAULT_PEN_SETTINGS, choosePenPoint, generatePenGcode, getPieceCode, textToStrokes, validatePenSettings } from "./index";

const piece = (id: string, w = 600, h = 400): Piece => ({
  id, code: id, name: id, material: "MDF", thickness: 18, width: w, height: h, quantity: 2,
  grainDirection: "none", rotationLocked: false, edgeBanding: { top: false, bottom: false, left: false, right: false },
  face: "TOP", operations: [], origin: { file: "t", line: 1, jsonPath: null },
});
const pieces = [piece("P1"), piece("P2", 100, 60)];
const nesting: NestingResult = {
  sheets: [{ index: 1, width: 1840, height: 2740, thickness: 18, material: "MDF", usedArea: 0, usableArea: 0, utilization: 0, items: [
    { instanceId: "a", pieceId: "P2", code: "P2", x: 10, y: 10, rotation: 0, width: 100, height: 60, copyIndex: 1 },
    { instanceId: "b", pieceId: "P1", code: "P1", x: 200, y: 10, rotation: 0, width: 600, height: 400, copyIndex: 1 },
  ] }],
  unplaced: [], totalPieces: 2, averageUtilization: 0, createdAt: "",
};
const o = { ...DEFAULT_PEN_SETTINGS, orientation: "LONGEST" as const };

describe("penMarking", () => {
  it("getPieceCode bate com o canto superior direito da etiqueta", () => {
    const labels = buildLabels({ name: "x", client: "c", settings: { sheet: {} } } as unknown as Project, pieces, nesting);
    nesting.sheets[0]!.items.forEach((it, i) => expect(getPieceCode(it, pieces)).toBe(labels[i]!.instanceLabel.toUpperCase()));
    expect(getPieceCode(nesting.sheets[0]!.items[0]!, pieces)).toBe("1.B");
  });
  it("textToStrokes converte minúsculas e troca largura/altura a 90°", () => {
    const a = textToStrokes("2.s", 10, 0), b = textToStrokes("2.S", 10, 0);
    expect(a.unsupported).toBeNull();
    expect(a.strokes).toEqual(b.strokes);
    expect(a.boxW).toBeCloseTo(21); expect(a.boxH).toBeCloseTo(10);
    const r = textToStrokes("2.S", 10, 90);
    expect(r.boxW).toBeCloseTo(10); expect(r.boxH).toBeCloseTo(21);
    expect(textToStrokes("2#", 10).unsupported).toBe("#");
  });
  it("choosePenPoint mantém o texto dentro da peça", () => {
    const rect = { x0: 0, y0: 0, x1: 200, y1: 100 };
    const c = choosePenPoint({ rect, obstacles: [] }, "12.AB", o);
    expect(c.ok).toBe(true);
    if (!c.ok) return;
    const s = textToStrokes("12.AB", c.point.height, c.point.rotation);
    for (const p of s.strokes.flat()) {
      expect(p.x + c.point.x).toBeGreaterThanOrEqual(10 - 1e-6); expect(p.x + c.point.x).toBeLessThanOrEqual(190 + 1e-6);
      expect(p.y + c.point.y).toBeGreaterThanOrEqual(10 - 1e-6); expect(p.y + c.point.y).toBeLessThanOrEqual(90 + 1e-6);
    }
  });
  it("peça pequena reduz a altura antes de ser pulada", () => {
    const small = choosePenPoint({ rect: { x0: 0, y0: 0, x1: 40, y1: 30 }, obstacles: [] }, "1.A", o);
    expect(small.ok && small.point.reduced && small.point.height < 10).toBe(true);
    const tiny = choosePenPoint({ rect: { x0: 0, y0: 0, x1: 25, y1: 22 }, obstacles: [] }, "1.A", o);
    expect(tiny.ok).toBe(false);
  });
  it("desvia de furos e gera G-code", () => {
    const c = choosePenPoint({ rect: { x0: 0, y0: 0, x1: 200, y1: 100 }, obstacles: [{ x0: 90, y0: 40, x1: 110, y1: 60 }] }, "1.A", o);
    expect(c.ok && (c.point.x !== 100 || c.point.y !== 50)).toBe(true);
    const [r] = generatePenGcode(nesting, pieces, o);
    expect(r!.marks.length).toBe(2);
    expect(r!.markZ).toBe(r!.sheet.thickness! - 0.1);
    expect(r!.text).toContain(`G1 Z${r!.markZ!.toFixed(3)}`);
    expect(validatePenSettings({ ...o, feed: -1 })).not.toEqual([]);
  });
});
