import { describe, expect, it } from "vitest";
import { defaultProject } from "./demo";
import { toSheet } from "./dxf";
import { planHtml, planPrintPages, sheetPlanSvg } from "./plan-sheet";
import type { NestedSheet, Piece, PlacedPiece } from "./types";

const piece: Piece = {
  id: "L", code: "L", name: "Peça em L", material: "MDF", thickness: 15,
  width: 200, height: 200, quantity: 1, grainDirection: "none", rotationLocked: false,
  edgeBanding: { top: false, bottom: false, left: false, right: false },
  face: "TOP", origin: { file: "test", line: 1, jsonPath: null },
  contour: [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 40 }, { x: 40, y: 40 }, { x: 40, y: 200 }, { x: 0, y: 200 }],
  operations: [{ id: "r", pieceId: "L", type: "INNER_CUT", x: 5, y: 5, width: 25, height: 25,
    diameter: null, depth: 15, angle: null, face: "TOP", tool: null, metadata: {} }],
};
const placed: PlacedPiece = { instanceId: "L#1", pieceId: "L", code: "L", x: 100, y: 100, width: 200, height: 200, rotation: 0, copyIndex: 1 };
const sheet: NestedSheet = { index: 1, width: 500, height: 500, material: "MDF", thickness: 15,
  items: [placed], usedArea: 14400, usableArea: 220900, utilization: 6.52 };

describe("Agrupamento do PDF por material e espessura", () => {
  it("separa materiais e espessuras, contando cada chapa sem alterar seus índices", () => {
    const sheets = [
      { ...sheet, index: 1, material: "Savana", thickness: 18 },
      { ...sheet, index: 2, material: "Branco TX", thickness: 18 },
      { ...sheet, index: 3, material: "Branco TX", thickness: 15 },
      { ...sheet, index: 4, material: "Branco TX", thickness: 15, offcutId: "sobra" },
    ];
    const pages = planPrintPages(sheets);
    expect(pages.map((p) => [p.material, p.thickness, p.quantity])).toEqual([
      ["Branco TX", 15, 2], ["Branco TX", 18, 1], ["Savana", 18, 1],
    ]);
    expect(pages.flatMap((p) => p.rows.flat()).map((s) => s.index)).toEqual([3, 4, 2, 1]);
    expect(sheets.map((s) => s.index)).toEqual([1, 2, 3, 4]);
  });

  it("continua grupos grandes em outra página com a quantidade total do grupo", () => {
    const pages = planPrintPages(Array.from({ length: 8 }, (_, i) => ({ ...sheet, index: i + 1 })));
    expect(pages.map((p) => p.rows.map((row) => row.length))).toEqual([[3, 3], [2]]);
    expect(pages.map((p) => p.quantity)).toEqual([8, 8]);
    expect(pages.map((p) => p.continuation)).toEqual([false, true]);
    expect(pages.flatMap((p) => p.rows.flat()).map((s) => s.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("não atribui uma espessura às chapas sem informação", () => {
    expect(planPrintPages([{ ...sheet, material: "", thickness: null }])[0]).toMatchObject({
      material: "NÃO INFORMADO", thickness: null, quantity: 1,
    });
    expect(planPrintPages([])).toEqual([]);
  });
});

describe("Plano e impressão seguem o contorno do DXF", () => {
  it.each([0, 90, 180, 270] as const)("desenha os vértices reais na rotação %i", (rotation) => {
    const project = defaultProject();
    const item = { ...placed, rotation, width: rotation % 180 ? 200 : 200, height: 200 };
    const drawing = sheetPlanSvg(project, [piece], { ...sheet, items: [item] }, 1);
    for (const vertex of piece.contour ?? []) {
      const p = toSheet(item, piece, vertex.x, vertex.y);
      expect(drawing).toContain(`${130 + p.x} ${240 + sheet.height - p.y}`);
    }
    expect(drawing).toContain('clip-rule="evenodd"');
    expect(drawing).toContain('fill-rule="evenodd"');
    expect(drawing).toContain('stroke-dasharray="18 12"');
  });

  it("deixa vazia a abertura passante e mantém a mesma forma no PDF", () => {
    const project = defaultProject();
    const svg = sheetPlanSvg(project, [piece], sheet, 1);
    const html = planHtml(project, [piece], { sheets: [sheet], unplaced: [], totalPieces: 1,
      averageUtilization: sheet.utilization, createdAt: "2026-10-03" });
    expect(svg).toContain("M235 635 L260 635 L260 610 L235 610 Z");
    expect(html).toContain(svg);
    const blind = { ...piece, operations: [{ ...piece.operations[0]!, depth: 10 }] };
    expect(sheetPlanSvg(project, [blind], sheet, 1)).not.toContain("M235 635 L260 635 L260 610 L235 610 Z");
  });

  it("usa o retângulo como alternativa quando não há contorno", () => {
    const svg = sheetPlanSvg(defaultProject(), [{ ...piece, contour: null, operations: [] }], sheet, 1);
    expect(svg).toContain("M230 640 L430 640 L430 440 L230 440 Z");
    expect(svg).not.toContain('stroke-dasharray="18 12"');
  });
});