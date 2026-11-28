import { describe, expect, it } from "vitest";
import { defaultProject } from "./demo";
import { grainMaterialKey } from "./material-grain";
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
  it.each([0, 90] as const)("encaixa a haste do T na abertura do U com rotação de %i°", (rotation) => {
    const s = settings();
    s.sheet = { ...s.sheet, width: 250, height: 382 };
    const u = {
      ...piece("U", [
        { x: 0, y: 0 }, { x: 220, y: 0 }, { x: 220, y: 300 }, { x: 151, y: 300 },
        { x: 151, y: 50 }, { x: 67, y: 50 }, { x: 67, y: 300 }, { x: 0, y: 300 },
      ]),
      width: 220, height: 300, grainDirection: "vertical", rotationLocked: true,
    } satisfies Piece;
    const t = {
      ...piece("T", [
        { x: 43, y: 0 }, { x: 103, y: 0 }, { x: 103, y: 150 }, { x: 180, y: 150 },
        { x: 180, y: 190 }, { x: 0, y: 190 }, { x: 0, y: 150 }, { x: 43, y: 150 },
      ]),
      width: 180, height: 190, grainDirection: "vertical", rotationLocked: true,
    } satisfies Piece;

    let batch: Piece[] = [u, t];
    if (rotation === 90) {
      s.materialGrainRules = { [grainMaterialKey("MDF", 15)]: { enabled: true, axis: "COMP" } };
      // Geometria de origem no eixo COMP. Ao girar 90° volta ao contorno acima.
      batch = [u, t].map((p) => ({
        ...p,
        width: p.height,
        height: p.width,
        contour: p.contour!.map(({ x, y }) => ({ x: y, y: p.width - x })),
        rotationLocked: false,
      }));
    }

    const result = runNesting(batch, s);
    expect(result.unplaced).toHaveLength(0);
    expect(result.sheets).toHaveLength(1);
    expect(result.sheets[0]?.items).toEqual([
      expect.objectContaining({ pieceId: "U", x: 15, y: 15, width: 220, height: 300, rotation }),
      expect.objectContaining({ pieceId: "T", x: 51, y: 177, width: 180, height: 190, rotation }),
    ]);
    expect(validateNestingClearances(result, s.sheet, batch, s).issues).toHaveLength(0);
  });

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
describe("encaixe de peças em L e curvas pelo contorno real", () => {
  const L = (id: string) => {
    const p = piece(id, [{ x: 0, y: 0 }, { x: 900, y: 0 }, { x: 900, y: 250 }, { x: 250, y: 250 }, { x: 250, y: 900 }, { x: 0, y: 900 }]);
    p.width = 900; p.height = 900;
    return p;
  };
  it("encaixa duas peças em L numa chapa onde as caixas retangulares não cabem", () => {
    const s = settings();
    s.sheet = { ...s.sheet, width: 1000, height: 1400, margin: 15, gap: 12 };
    const a = L("A"), b = L("B");
    const r = runNesting([a, b], s);
    expect(r.unplaced).toHaveLength(0);
    expect(r.sheets).toHaveLength(1);
    expect(validateNestingClearances(r, s.sheet, [a, b], s).issues).toHaveLength(0);
  });
  it("respeita o veio: peça com veio nunca gira 90°/270° no encaixe", () => {
    const s = settings();
    s.sheet = { ...s.sheet, width: 1000, height: 1400, margin: 15, gap: 12 };
    const a = L("A"), b = L("B");
    a.grainDirection = "vertical"; b.grainDirection = "vertical";
    const r = runNesting([a, b], s);
    for (const sh of r.sheets) for (const it of sh.items) expect([0, 180]).toContain(it.rotation);
  });
  it("preserva peças, veio e folgas ao testar ordens alternativas em lotes irregulares", () => {
    const s = settings();
    s.sheet = { ...s.sheet, width: 1000, height: 1400, margin: 15, gap: 12 };
    const a = L("A"), b = L("B"), c = piece("C");
    c.width = 300; c.height = 300;
    const groups = [
      [a, b, c],
      [a, b, { ...c, id: "D", code: "D", width: 250, height: 250 }, { ...c, id: "E", code: "E", width: 200, height: 200 }],
    ];
    for (const batch of groups) {
      const baseline = runNesting(batch, s, undefined, [], { contourMultiStart: false });
      const optimized = runNesting(batch, s, undefined, [], { contourMultiStart: true });
      expect(optimized.sheets.length).toBeLessThanOrEqual(baseline.sheets.length);
      expect(optimized.unplaced).toHaveLength(0);
      expect(optimized.totalPieces).toBe(batch.length);
      expect(new Set(optimized.sheets.flatMap((sheet) => sheet.items.map((i) => i.instanceId))).size).toBe(batch.length);
      expect(validateNestingClearances(optimized, s.sheet, batch, s).issues).toHaveLength(0);
      console.info("contour benchmark", batch.length, "baseline", baseline.sheets.length, "optimized", optimized.sheets.length);
    }
  });

  it("mantém apenas 0°/180° quando o veio restringe o contorno", () => {
    const s = settings();
    s.sheet = { ...s.sheet, width: 1000, height: 1400, margin: 15, gap: 12 };
    const batch = [L("G1"), L("G2"), { ...piece("R"), width: 320, height: 320 }];
    for (const item of batch) item.grainDirection = "vertical";
    const result = runNesting(batch, s, undefined, [], { contourMultiStart: true });
    expect(result.unplaced).toHaveLength(0);
    expect(result.sheets.flatMap((sheet) => sheet.items).every((p) => p.rotation === 0 || p.rotation === 180)).toBe(true);
    expect(validateNestingClearances(result, s.sheet, batch, s).issues).toHaveLength(0);
  });

  it("encaixa peça curva (semicírculo) usando o contorno discretizado", () => {
    const s = settings();
    s.sheet = { ...s.sheet, width: 600, height: 600, margin: 15, gap: 12 };
    const arc = Array.from({ length: 33 }, (_, i) => ({ x: 250 + 250 * Math.cos(Math.PI * i / 32), y: 250 * Math.sin(Math.PI * i / 32) }));
    const half = piece("H", arc); half.width = 500; half.height = 250;
    const batch = [half, { ...piece("Q"), width: 120, height: 120 }];
    const r = runNesting(batch, s);
    expect(r.unplaced).toHaveLength(0);
    const curved = r.sheets[0]!.items.find((item) => item.pieceId === "H")!;
    const square = r.sheets[0]!.items.find((item) => item.pieceId === "Q")!;
    expect(square.y).toBeLessThan(curved.y + curved.height + s.sheet.gap);
    expect(validateNestingClearances(r, s.sheet, batch, s).issues).toHaveLength(0);
  });
});
