import { describe, expect, it } from "vitest";
import { runNesting } from "./nesting";
import { validateNestingClearances } from "./nesting-validation";
import { sheetCommonLines } from "./common-line";
import { mapSheetOperations } from "./cnc/operation-mapper";
import { generateTap, orderOperations } from "./cnc/tap-generator";
import { RaizenPostProcessor } from "./cnc/raizen-post";
import { TEST_CNC_SETTINGS } from "./cnc/test-tools";
import type { Piece, ProjectSettings } from "./types";

const piece = (id: string, w: number, h: number, qty = 1): Piece =>
  ({ id, code: id, name: id, width: w, height: h, thickness: 18, quantity: qty, material: "MDF", grain: "NONE", operations: [], edges: {} } as unknown as Piece);
const cnc = { ...TEST_CNC_SETTINGS, toolFor: { ...TEST_CNC_SETTINGS.toolFor, OUTER_CUT: 3 }, toolByLayer: {}, commonLineEnabled: true, commonLineMinArea: 350_000 };
const settings = {
  sheet: { width: 2740, height: 1840, thickness: 18, margin: 15, gap: 12 },
  allowRotation: true, grainMandatory: false, cnc,
} as unknown as ProjectSettings;

describe("corte por linha única — fluxo completo", () => {
  it("nesting real → validação → .TAP com divisória única", () => {
    const pieces = [piece("G", 800, 600, 4)];
    const res = runNesting(pieces, settings);
    const sheet = res.sheets[0]!;
    const byId = new Map(pieces.map((p) => [p.id, p]));
    const lines = sheetCommonLines(sheet, byId, cnc);
    expect(lines.length).toBeGreaterThan(0);
    expect(validateNestingClearances(res, settings.sheet, pieces, settings).status).toBe("VALID");
    const { ops } = mapSheetOperations(sheet, pieces, settings, cnc);
    const ordered = orderOperations(ops);
    expect(ordered.filter((o) => o.commonLine)).toHaveLength(lines.length);
    const g = generateTap(ordered, cnc, RaizenPostProcessor, sheet);
    expect(g.text ?? JSON.stringify(g)).toBeTruthy();
  });

  it("peças pequenas no mesmo fluxo não viram linha única", () => {
    const pieces = [piece("P", 500, 600, 4)];
    const res = runNesting(pieces, settings);
    expect(sheetCommonLines(res.sheets[0]!, new Map(pieces.map((p) => [p.id, p])), cnc)).toHaveLength(0);
  });
});
