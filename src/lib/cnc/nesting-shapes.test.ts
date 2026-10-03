import { describe, expect, it } from "vitest";
import { defaultProject } from "./demo";
import { runNesting } from "./nesting";
import { outerContour, shapesClear, throughCutouts } from "./nesting-shapes";
import { validateNestingClearances } from "./nesting-validation";
import type { Piece, PlacedPiece } from "./types";

const piece = (id: string, contour?: { x: number; y: number }[]): Piece => ({
  id, code: id, name: id, material: "MDF", thickness: 15,
  width: 200, height: 200, quantity: 1, grainDirection: "none", rotationLocked: false,
  edgeBanding: { top: false, bottom: false, left: false, right: false },
  face: "TOP", origin: { file: "test", line: 1, jsonPath: null }, operations: [], ...(contour ? { contour } : {}),
});
const placed = (p: Piece, x: number, y: number): PlacedPiece => ({
  instanceId: `${p.id}#1`, pieceId: p.id, code: p.code, x, y, width: p.width ?? 0, height: p.height ?? 0, rotation: 0, copyIndex: 1,
});
const settings = () => {
  const s = defaultProject().settings;
  s.sheet = { ...s.sheet, width: 500, height: 500, margin: 15, gap: 12, material: "MDF", thickness: 15 };
  s.nestingQuality = "fast";
  return s;
};

describe("encaixe pela forma real", () => {
  it("admite bounding boxes sobrepostas quando os contornos mantêm o GAP", () => {
    const a = piece("L", [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 40 }, { x: 40, y: 40 }, { x: 40, y: 200 }, { x: 0, y: 200 }]);
    const b = piece("B"); b.width = 100; b.height = 100;
    const s = settings();
    expect(shapesClear(placed(a, 15, 15), a, placed(b, 70, 70), b, s, 12)).toBe(true);
    const result = runNesting([a, b], s);
    expect(result.unplaced).toHaveLength(0);
    expect(validateNestingClearances(result, s.sheet, [a, b], s).issues).toHaveLength(0);
    expect(result.sheets[0]?.items).toHaveLength(2);
    expect(outerContour(a, result.sheets[0]!.items.find((i) => i.pieceId === "L")!)).toHaveLength(6);
  });

  it("só permite encaixar dentro de recorte passante documentado", () => {
    const frame = piece("frame"); frame.width = 300; frame.height = 300;
    frame.operations = [{ id: "inner", pieceId: frame.id, type: "INNER_CUT", x: 50, y: 50, width: 200, height: 200, diameter: null, depth: 15, angle: null, face: "TOP", tool: null, metadata: {} }];
    const inside = piece("inside"); inside.width = 100; inside.height = 100;
    const s = settings();
    expect(throughCutouts(frame, s)).toHaveLength(1);
    expect(shapesClear(placed(frame, 15, 15), frame, placed(inside, 115, 115), inside, s, 12)).toBe(true);
    frame.operations[0]!.depth = 10;
    expect(throughCutouts(frame, s)).toHaveLength(0);
    expect(shapesClear(placed(frame, 15, 15), frame, placed(inside, 115, 115), inside, s, 12)).toBe(false);
  });

  it.each(["bl", "br", "tl", "tr"] as const)("ancora forma irregular no canto %s", (origin) => {
    const p = piece("L", [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 40 }, { x: 40, y: 40 }, { x: 40, y: 200 }, { x: 0, y: 200 }]);
    const s = settings(); s.cnc = { ...s.cnc!, sheetOrigin: origin };
    const result = runNesting([p], s), item = result.sheets[0]?.items[0];
    expect(item).toBeDefined();
    expect(item?.x).toBe(origin === "br" || origin === "tr" ? 285 : 15);
    expect(item?.y).toBe(origin === "tl" || origin === "tr" ? 285 : 15);
    expect(item?.rotation).toBe(origin === "tr" ? 180 : 0);
    expect(validateNestingClearances(result, s.sheet, [p], s).issues).toHaveLength(0);
  });
});