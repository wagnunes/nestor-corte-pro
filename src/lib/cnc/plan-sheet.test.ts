import { describe, expect, it } from "vitest";
import { defaultProject } from "./demo";
import { toSheet } from "./dxf";
import { planHtml, sheetPlanSvg } from "./plan-sheet";
import { buildLabels } from "./labels";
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
describe("Plano de corte — sequência de peças igual às etiquetas", () => {
  const first: Piece = { ...piece, id: "first", code: "COD_REPETIDO",
    name: "LAT_ESQ", width: 400, height: 350, contour: null, operations: [] };
  const second: Piece = { ...piece, id: "second", code: "COD_REPETIDO",
    name: "LAT_DIR", width: 160, height: 400, contour: null, operations: [] };
  const items: PlacedPiece[] = [
    { instanceId: "first#1", pieceId: first.id, code: first.code,
      x: 20, y: 20, width: 400, height: 350, rotation: 0, copyIndex: 1 },
    { instanceId: "second#1", pieceId: second.id, code: second.code,
      x: 500, y: 20, width: 160, height: 400, rotation: 0, copyIndex: 1 },
    { instanceId: "second#2", pieceId: second.id, code: second.code,
      x: 720, y: 20, width: 160, height: 400, rotation: 0, copyIndex: 2 },
  ];
  const current: NestedSheet = { ...sheet, width: 1200, height: 800, items };
  const batch = { sheets: [current], unplaced: [], totalPieces: 3,
    averageUtilization: 30, createdAt: "2026-11-08" };

  it("substitui LAT_ESQ/LAT_DIR no centro por 1.A/1.B e 2.B nas cópias", () => {
    const project = defaultProject();
    const svg = sheetPlanSvg(project, [first, second], current, 1);
    const labels = buildLabels(project, [first, second], batch)
      .filter(label => label.module !== "SOBRA");
    expect(labels.map(label => label.instanceLabel)).toEqual(["1.A", "1.B", "2.B"]);
    for (const label of labels) {
      // Cada instância repete sua sequência no canto e no texto central.
      expect(svg.match(new RegExp(`>${label.instanceLabel.replace(".", "\\\\.")}</text>`, "g"))?.length)
        .toBeGreaterThanOrEqual(2);
    }
    expect(svg).not.toContain(">LAT_ESQ</text>");
    expect(svg).not.toContain(">LAT_DIR</text>");
    // Nomes/códigos originais não são regravados no projeto.
    expect(first.name).toBe("LAT_ESQ");
    expect(second.name).toBe("LAT_DIR");
  });

  it("mostra a sequência em peças estreitas/verticais e mantém as dimensões", () => {
    const svg = sheetPlanSvg(defaultProject(), [first, second], current, 1);
    expect(svg).toMatch(/rotate\(-90 [^>]+>1\.B<\/text>/);
    expect(svg).toMatch(/rotate\(-90 [^>]+>2\.B<\/text>/);
    expect(svg).toContain(">400 X 160</text>");
  });

  it("usa o mesmo código na prévia SVG e na impressão/PDF gerada em HTML", () => {
    const project = defaultProject();
    const svg = sheetPlanSvg(project, [first, second], current, 1);
    const html = planHtml(project, [first, second], batch);
    expect(html).toContain(svg);
    expect(html).toContain(">1.A</text>");
    expect(html).toContain(">1.B</text>");
    expect(html).toContain(">2.B</text>");
  });

  it("se a peça estiver ausente do projeto, mostra o código real sem inventar sequência", () => {
    const unknown = { ...items[0]!, pieceId: "missing", code: "COD_SEM_PECA" };
    const svg = sheetPlanSvg(defaultProject(), [first, second],
      { ...current, items: [unknown] }, 1);
    expect(svg).toContain(">COD_SEM_PECA</text>");
    expect(svg).not.toContain(">1.A</text>");
  });
});
