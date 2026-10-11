import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bulgePoints, parseDxfPieces } from "./dxf-import";

const text = readFileSync(new URL("./__fixtures__/Cores_Branco_Tx_15mm_Corte_1.dxf", import.meta.url), "utf8");

describe("importação DXF", () => {
  it("lê a peça com arcos de bulge", () => {
    const { pieces } = parseDxfPieces(text, "Cores_Branco_Tx_15mm_Corte_1.dxf");
    expect(pieces).toHaveLength(1);
    const p = pieces[0]!;
    expect(p.material).toBe("Branco Tx");
    expect(p.thickness).toBe(15);
    expect(p.contour!.length).toBeGreaterThan(20);
    for (const pt of p.contour!) {
      expect(pt.x).toBeGreaterThanOrEqual(-1e-6);
      expect(pt.y).toBeGreaterThanOrEqual(-1e-6);
    }
    expect(p.height).toBeGreaterThanOrEqual(1444.6);
  });
  it("bulge 1 = semicírculo", () => {
    const pts = bulgePoints({ x: 0, y: 0 }, { x: 10, y: 0 }, 1, 0.5);
    const mid = pts[Math.floor(pts.length / 2)]!;
    expect(Math.abs(mid.y)).toBeCloseTo(5, 0);
    expect(mid.y).toBeLessThan(0); // anti-horário de (0,0) a (10,0) passa por baixo
  });
});
