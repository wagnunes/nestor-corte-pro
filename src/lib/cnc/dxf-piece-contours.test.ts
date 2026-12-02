import { describe, expect, it } from "vitest";
import { applyDxfContours, parseDxfContoursForPiece, positionDxfContour } from "./dxf-piece-contours";
import { decodePoints } from "./geometry";
import type { Piece } from "./types";

const piece = (): Piece => ({
  id: "p1", code: "P1", name: "Lateral", material: "MDF", thickness: 18, width: 600, height: 400,
  quantity: 1, operations: [], contour: null,
} as unknown as Piece);

const lw = (layer: string, pts: [number, number, number?][], closed = true) =>
  ["0", "LWPOLYLINE", "8", layer, "90", String(pts.length), "70", closed ? "1" : "0",
    ...pts.flatMap(([x, y, b]) => ["10", String(x), "20", String(y), ...(b ? ["42", String(b)] : [])])].join("\n");
const circle = (layer: string, x: number, y: number, r: number) =>
  ["0", "CIRCLE", "8", layer, "10", String(x), "20", String(y), "40", String(r)].join("\n");
const dxf = (...e: string[]) => ["0", "SECTION", "2", "ENTITIES", ...e, "0", "ENDSEC", "0", "EOF"].join("\n");

describe("importar DXF de contornos para peça existente", () => {
  it("retângulo interno em camada de recorte vira INNER_CUT passante", () => {
    const r = parseDxfContoursForPiece(dxf(lw("05_RECORTES", [[100, 100], [200, 100], [200, 150], [100, 150]])), piece());
    expect(r.candidates).toHaveLength(1);
    const c = r.candidates[0]!;
    expect(c.suggestedRole).toBe("INNER_CUT");
    expect(c.depth).toBe(18);
    expect(c.blocked).toBe(false);
    const patch = applyDxfContours(piece(), [{ candidate: c, role: "INNER_CUT", depth: c.depth }], "a.dxf", "t");
    const op = patch.operations[0]!;
    expect(op.type).toBe("INNER_CUT");
    expect([op.x, op.y, op.width, op.height]).toEqual([100, 100, 100, 50]);
    expect(decodePoints(op.metadata["points"])).toHaveLength(4);
  });

  it("círculo Ø80 vira recorte; Ø35 é ignorado", () => {
    const r = parseDxfContoursForPiece(dxf(circle("05_RECORTES", 300, 200, 40), circle("0", 50, 50, 17.5)), piece());
    expect(r.candidates).toHaveLength(1);
    expect(r.candidates[0]!.circleDiameter).toBe(80);
    expect(r.warnings.some((w) => w.includes("Ø35"))).toBe(true);
  });

  it("forma com bulge gera arco discretizado", () => {
    const r = parseDxfContoursForPiece(dxf(lw("05_RECORTES", [[100, 100, 1], [200, 100], [200, 50]])), piece());
    expect(r.candidates[0]!.points.length).toBeGreaterThan(10);
  });

  it("forma fora da peça fica bloqueada e não é aplicada", () => {
    const r = parseDxfContoursForPiece(dxf(lw("05_RECORTES", [[550, 100], [650, 100], [650, 150], [550, 150]])), piece());
    const c = r.candidates[0]!;
    expect(c.blocked).toBe(true);
    expect(applyDxfContours(piece(), [{ candidate: c, role: "INNER_CUT", depth: 18 }], "a.dxf").operations).toHaveLength(0);
  });

  it("reposiciona um recorte fora da peça e grava suas coordenadas finais", () => {
    const p = piece();
    const source = parseDxfContoursForPiece(
      dxf(lw("05_RECORTES", [[850, 70], [950, 70], [950, 120], [850, 120]])), p,
    ).candidates[0]!;
    const moved = positionDxfContour(source, p, { x: -750.25, y: 20.5 });
    expect(source.blocked).toBe(true);
    expect(source.points[0]).toEqual({ x: 850, y: 70 });
    expect(moved).toMatchObject({ blocked: false, issues: [], area: source.area, depth: source.depth });
    const op = applyDxfContours(p, [{ candidate: moved, role: "INNER_CUT", depth: moved.depth }], "a.dxf").operations[0]!;
    expect([op.x, op.y, op.width, op.height]).toEqual([99.75, 90.5, 100, 50]);
    expect(decodePoints(op.metadata["points"])).toEqual(moved.points);
    const outside = positionDxfContour(source, p, { x: -300, y: 0 });
    expect(outside.blocked).toBe(true);
    expect(() => applyDxfContours(p, [{ candidate: { ...outside, blocked: false }, role: "INNER_CUT", depth: 18 }], "a.dxf"))
      .toThrow(/Fora dos limites/);
  });

  it("bloqueia recorte movido que atravessa um recuo no contorno real da peça", () => {
    const p = { ...piece(), contour: [
      { x: 0, y: 0 }, { x: 600, y: 0 }, { x: 600, y: 400 }, { x: 350, y: 400 },
      { x: 350, y: 200 }, { x: 250, y: 200 }, { x: 250, y: 400 }, { x: 0, y: 400 },
    ] };
    const source = parseDxfContoursForPiece(
      dxf(lw("05_RECORTES", [[100, 50], [450, 50], [450, 100], [100, 100]])), p,
    ).candidates[0]!;
    expect(applyDxfContours(p, [{ candidate: source, role: "INNER_CUT", depth: 18 }], "a.dxf").operations).toHaveLength(1);
    const moved = positionDxfContour(source, p, { x: 0, y: 200 });
    expect(() => applyDxfContours(p, [{ candidate: moved, role: "INNER_CUT", depth: 18 }], "a.dxf"))
      .toThrow(/contorno externo/);
  });

  it("forma aberta é ignorada com aviso", () => {
    const r = parseDxfContoursForPiece(dxf(lw("05_RECORTES", [[100, 100], [200, 100], [200, 150]], false)), piece());
    expect(r.candidates).toHaveLength(0);
    expect(r.warnings.some((w) => w.includes("aberto"))).toBe(true);
  });

  it("contorno externo em L do tamanho da peça vira contorno da peça", () => {
    const L = lw("0", [[0, 0], [600, 0], [600, 200], [300, 200], [300, 400], [0, 400]]);
    const r = parseDxfContoursForPiece(dxf(L), piece());
    const c = r.candidates[0]!;
    expect(c.suggestedRole).toBe("OUTER_CUT");
    const patch = applyDxfContours(piece(), [{ candidate: c, role: "OUTER_CUT", depth: null }], "a.dxf");
    expect(patch.contour).toHaveLength(6);
    expect(patch.operations).toHaveLength(0);
  });

  it("não altera a peça original", () => {
    const p = piece();
    const snapshot = JSON.stringify(p);
    const r = parseDxfContoursForPiece(dxf(lw("05_RECORTES", [[100, 100], [200, 100], [200, 150], [100, 150]])), p);
    applyDxfContours(p, [{ candidate: r.candidates[0]!, role: "INNER_CUT", depth: 18 }], "a.dxf");
    expect(JSON.stringify(p)).toBe(snapshot);
  });

  it("camada sem indicação de passante deixa profundidade null", () => {
    const r = parseDxfContoursForPiece(dxf(lw("FURACAO", [[100, 100], [200, 100], [200, 150], [100, 150]])), piece());
    expect(r.candidates[0]!.depth).toBeNull();
    const patch = applyDxfContours(piece(), [{ candidate: r.candidates[0]!, role: "INNER_CUT", depth: null }], "a.dxf");
    expect(patch.operations[0]!.depth).toBeNull();
  });
});
