import { describe, expect, it } from "vitest";
import { TEST_CNC_SETTINGS } from "./cnc/test-tools";
import { exportSheetTap } from "./cnc/cnc-exporter";
import { RaizenPostProcessor } from "./cnc/raizen-post";
import { defaultProject } from "./demo";
import { generateSheetDxf } from "./dxf";
import { buildLabels } from "./labels";
import { nestInBackground } from "./nesting-background";
import { buildReplacementCut } from "./replacement-cut";
import type { Piece } from "./types";

const part = (id: string, overrides: Partial<Piece> = {}): Piece => ({
  id, code: `P-${id}`, name: id, material: "MDF", thickness: 18, width: 400, height: 300,
  quantity: 1, grainDirection: "vertical", rotationLocked: true, face: "TOP",
  origin: { file: "projeto.json", line: null, jsonPath: null },
  edgeBanding: { top: true, bottom: false, left: false, right: false },
  operations: [],
  ...overrides,
});

describe("recorte de reposição", () => {
  it("usa uma sobra compatível e conserva o contorno, a fita, o código e a furação da peça", async () => {
    const source = defaultProject();
    source.settings.cnc = TEST_CNC_SETTINGS;
    const panel = part("01", {
      quantity: 4,
      contour: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 150 },
        { x: 250, y: 150 }, { x: 250, y: 300 }, { x: 0, y: 300 }],
      edgeTapes: { top: "MDF branco", bottom: null, left: null, right: null },
      operations: [{
        id: "hole-01", pieceId: "01", type: "HOLE", x: 60, y: 70, width: null, height: null,
        diameter: 5, depth: 10, angle: null, face: "TOP", tool: null, metadata: {},
      }],
    });
    const { project, pieces } = buildReplacementCut(source, "original", [panel, part("02")], new Map([[panel.id, 1]]), "new");
    expect(project).toMatchObject({ id: "new", replacementOf: { projectId: "original", name: source.name } });
    expect(pieces).toEqual([{ ...panel, quantity: 1 }]);
    expect(pieces[0]?.operations).not.toBe(panel.operations);
    expect(project.settings).toEqual(source.settings);
    expect(panel.quantity).toBe(4);

    const nesting = await nestInBackground({ pieces, settings: project.settings, offcuts: [
      { id: "wrong", width: 500, height: 400, material: "MDF", thickness: 15 },
      { id: "stock", width: 600, height: 500, material: "MDF", thickness: 18 },
    ] });
    expect(nesting.totalPieces).toBe(1);
    expect(nesting.unplaced).toEqual([]);
    expect(nesting.sheets).toHaveLength(1);
    const sheet = nesting.sheets[0]!;
    expect(sheet.offcutId).toBe("stock");
    expect(buildLabels(project, pieces, nesting)[0]).toMatchObject({
      code: panel.code, project: source.name, contour: panel.contour, operations: panel.operations,
    });
    expect(generateSheetDxf(sheet, pieces, project.settings)).toContain("ENTITIES");
    const tap = exportSheetTap(sheet, pieces, project.settings, RaizenPostProcessor);
    expect(tap.ops.some((op) => op.kind === "DRILL")).toBe(true);
    expect(tap.text, JSON.stringify(tap.issues)).toBeTruthy();
  });

  it("mantém grupos de veio completos e conserva a direção nas reposições avulsas", () => {
    const source = defaultProject();
    const pieces = [part("a", { grainGroup: { id: "fronts", order: 0 } }),
      part("b", { grainGroup: { id: "fronts", order: 1 } })];
    const full = buildReplacementCut(source, null, pieces, new Map([["a", 1], ["b", 1]]), "full");
    const partial = buildReplacementCut(source, null, pieces, new Map([["b", 1]]), "partial");
    expect(full.pieces).toEqual(pieces);
    expect(partial.pieces[0]?.grainDirection).toBe("vertical");
    expect(partial.pieces[0]?.grainGroup).toBeUndefined();
    expect(pieces[1]?.grainGroup?.id).toBe("fronts");
  });

  it("recusa uma seleção vazia, peças ausentes e quantidades fora do lote original", () => {
    const build = (selection: Map<string, number>) => buildReplacementCut(defaultProject(), null, [part("a")], selection, "new");
    expect(() => build(new Map())).toThrow("Selecione");
    expect(() => build(new Map([["missing", 1]]))).toThrow("seleção mudou");
    for (const quantity of [0, 1.5, 2, NaN]) {
      expect(() => build(new Map([["a", quantity]]))).toThrow("quantidade válida");
    }
  });
});
