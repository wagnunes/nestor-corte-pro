import { describe, expect, it } from "vitest";
import { isLargeHoleCut, layerNameForOperation } from "./dxf";
import type { CNCOperation } from "./types";
const op = (diameter: number): CNCOperation => ({ id: "o", pieceId: "p", type: "HOLE", x: 100, y: 100, width: null, height: null, diameter, depth: 13, angle: null, face: "TOP", tool: null, metadata: {} });
describe("furos acima de Ø35", () => {
  it("viram recorte", () => {
    for (const d of [36, 60]) { expect(isLargeHoleCut(op(d))).toBe(true); expect(layerNameForOperation(op(d))).toBe("05_RECORTES"); }
  });
  it("Ø35 e Ø8 continuam furos", () => {
    for (const d of [35, 8]) { expect(isLargeHoleCut(op(d))).toBe(false); expect(layerNameForOperation(op(d))).toContain("FUROS"); }
  });
});
