import { describe, expect, it } from "vitest";
import { summarizeSheets, summarizeTapes } from "./materials-summary";
import type { NestingResult, Piece } from "./types";

const piece = (over: Partial<Piece>): Piece => ({
  id: "p1",
  code: "P1",
  name: "Peça 1",
  material: "MDF BRANCO TX",
  thickness: 15,
  width: 1000,
  height: 500,
  quantity: 2,
  grainDirection: "none",
  rotationLocked: false,
  edgeBanding: { top: false, bottom: false, left: false, right: false },
  face: "TOP",
  operations: [],
  origin: { file: "t.csv", line: 1, jsonPath: null },
  ...over,
});

const nesting = (sheets: NestingResult["sheets"]): NestingResult => ({
  sheets,
  unplaced: [],
  totalPieces: 0,
  averageUtilization: 0,
  createdAt: "2026-10-16",
});

describe("summarizeSheets", () => {
  it("agrupa chapas do nesting por material e espessura", () => {
    const n = nesting([
      { index: 1, width: 2740, height: 1840, thickness: 15, material: "MDF BRANCO TX", items: [], usedArea: 0, usableArea: 0, utilization: 0 },
      { index: 2, width: 2740, height: 1840, thickness: 15, material: "MDF BRANCO TX", items: [], usedArea: 0, usableArea: 0, utilization: 0 },
      { index: 1, width: 2740, height: 1840, thickness: 25, material: "MDF SAVANA", items: [], usedArea: 0, usableArea: 0, utilization: 0 },
    ]);
    const s = summarizeSheets(n, []);
    expect(s.estimated).toBe(false);
    expect(s.totalSheets).toBe(3);
    expect(s.groups).toHaveLength(2);
    const branco = s.groups.find((g) => g.material === "MDF BRANCO TX")!;
    expect(branco.sheetCount).toBe(2);
    expect(branco.totalAreaM2).toBeCloseTo(2 * 2740 * 1840 / 1e6, 5);
  });

  it("sem nesting, estima pela área das peças", () => {
    const s = summarizeSheets(null, [piece({})]);
    expect(s.estimated).toBe(true);
    expect(s.totalSheets).toBe(0);
    expect(s.groups[0]!.totalAreaM2).toBeCloseTo((1000 * 500 * 2) / 1e6, 5);
  });

  it("material ausente vira NÃO INFORMADO", () => {
    const s = summarizeSheets(null, [piece({ material: "" })]);
    expect(s.groups[0]!.material).toBe("NÃO INFORMADO");
  });
});

describe("summarizeTapes", () => {
  it("soma metragem por nome de fita, multiplicada pela quantidade", () => {
    const p = piece({
      edgeBanding: { top: true, bottom: true, left: true, right: false },
      edgeTapes: { top: "FITA BRANCO15 0,45", bottom: "FITA BRANCO15 0,45", left: "FITA CARVALHO 0,45", right: null },
    });
    const s = summarizeTapes([p]);
    const branco = s.groups.find((g) => g.tape === "FITA BRANCO15 0,45")!;
    // (1000 + 1000) mm * 2 un = 4 ml
    expect(branco.meters).toBeCloseTo(4, 5);
    const carv = s.groups.find((g) => g.tape === "FITA CARVALHO 0,45")!;
    // 500 mm * 2 un = 1 ml
    expect(carv.meters).toBeCloseTo(1, 5);
    expect(s.totalMeters).toBeCloseTo(5, 5);
  });

  it("fita sem nome usa o material da peça, sem inventar espessura", () => {
    const p = piece({ edgeBanding: { top: true, bottom: false, left: false, right: false } });
    const s = summarizeTapes([p]);
    expect(s.groups[0]!.tape).toBe("FITA MDF BRANCO TX");
  });

  it("ignora peças sem dimensão", () => {
    const s = summarizeTapes([piece({ width: null, edgeBanding: { top: true, bottom: false, left: false, right: false } })]);
    expect(s.groups).toHaveLength(0);
  });
});
