import { describe, expect, it } from "vitest";
import { defaultProject } from "./demo";
import { runNesting } from "./nesting";
import { actualArea, outerContour, shapesClear, throughCutouts } from "./nesting-shapes";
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
  it("encaixa peça curva (semicírculo) usando o contorno discretizado", () => {
    const s = settings();
    s.sheet = { ...s.sheet, width: 600, height: 600, margin: 15, gap: 12 };
    const arc = Array.from({ length: 33 }, (_, i) => ({ x: 250 + 250 * Math.cos(Math.PI * i / 32), y: 250 * Math.sin(Math.PI * i / 32) }));
    const half = piece("H", arc); half.width = 500; half.height = 250;
    const r = runNesting([half, { ...piece("Q"), width: 120, height: 120 }], s);
    expect(r.unplaced).toHaveLength(0);
    expect(validateNestingClearances(r, s.sheet, [half], s).issues).toHaveLength(0);
  });
});


describe("métricas físicas e segurança do nesting otimizado", () => {
  it("desconta recortes passantes da área sólida, mas nunca cavidades cegas ou Face B", () => {
    const p = piece("frame");
    p.width = 300; p.height = 300;
    p.operations = [{
      id: "inner", pieceId: p.id, type: "INNER_CUT",
      x: 50, y: 50, width: 200, height: 200,
      diameter: null, depth: 15, angle: null, face: "TOP", tool: null, metadata: {},
    }];
    const s = settings();
    expect(actualArea(p)).toBe(90_000); // compatibilidade sem parâmetros
    expect(actualArea(p, s)).toBeCloseTo(50_000, 3);
    p.operations[0]!.depth = 10;
    expect(actualArea(p, s)).toBeCloseTo(90_000, 3);
    p.operations[0]!.depth = 15; p.operations[0]!.face = "BOTTOM";
    expect(actualArea(p, s)).toBeCloseTo(90_000, 3);
  });

  it("mede a ocupação da chapa pela área real das peças, não pela caixa envolvente", () => {
    const a = piece("L", [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 40 }, { x: 40, y: 40 }, { x: 40, y: 200 }, { x: 0, y: 200 }]);
    const b = piece("B"); b.width = 100; b.height = 100;
    const s = settings(), result = runNesting([a, b], s);
    expect(result.unplaced).toHaveLength(0);
    expect(result.sheets[0]!.usedArea).toBeCloseTo(actualArea(a, s) + actualArea(b, s), 3);
    const expected = result.sheets.reduce((total, sh) => total + sh.usedArea, 0) /
      result.sheets.reduce((total, sh) => total + sh.usableArea, 0) * 100;
    expect(result.averageUtilization).toBeCloseTo(expected, 6);
    expect(validateNestingClearances(result, s.sheet, [a, b], s).issues).toHaveLength(0);
  });

  it("mantém GAP efetivo para chapas grossas e peças rotacionadas", () => {
    const a = piece("A"), b = piece("B"), c = piece("C");
    for (const p of [a, b, c]) p.thickness = 25;
    const s = settings();
    s.sheet = { ...s.sheet, width: 650, height: 650, gap: 7, thickGap: 10, thickGapMinThickness: 25, thickness: 25 };
    const result = runNesting([a, b, c], s);
    expect(result.unplaced).toHaveLength(0);
    expect(validateNestingClearances(result, s.sheet, [a, b, c], s).issues).toHaveLength(0);
  });

  it("permite peça até a margem física, sem exigir GAP no lado exterior da chapa", () => {
    const s = settings();
    s.sheet = { ...s.sheet, width: 430, height: 430, margin: 15, gap: 12 };
    const p = piece("full"); p.width = 400; p.height = 400;
    const result = runNesting([p], s);
    expect(result.unplaced).toHaveLength(0);
    expect(result.sheets).toHaveLength(1);
    expect(result.sheets[0]?.items[0]).toMatchObject({ x: 15, y: 15, width: 400, height: 400 });
    expect(validateNestingClearances(result, s.sheet, [p], s).issues).toHaveLength(0);
  });

  it("mantém instâncias únicas e folgas após realocação de peças em L entre chapas", () => {
    const lshape = [{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 170 },
      { x: 170, y: 170 }, { x: 170, y: 500 }, { x: 0, y: 500 }];
    const parts = [
      ...Array.from({ length: 3 }, (_, i) => {
        const p = piece(`L${i}`, lshape);
        p.width = 500; p.height = 500;
        return p;
      }),
      ...Array.from({ length: 4 }, (_, i) => {
        const p = piece(`R${i}`); p.width = 140; p.height = 140; return p;
      }),
    ];
    const s = settings(); s.sheet = { ...s.sheet, width: 700, height: 950, margin: 15, gap: 12 };
    const result = runNesting(parts, s, undefined, [], { advanced: false });
    const got = result.sheets.flatMap((sheet) => sheet.items);
    expect(got.length + result.unplaced.length).toBe(parts.length);
    expect(new Set(got.map((it) => it.instanceId)).size).toBe(got.length);
    expect(validateNestingClearances(result, s.sheet, parts, s).issues).toHaveLength(0);
  });

  it("testa ordenação de sobras sem alterar geometria ou duplicar peças", () => {
    const parts = [piece("P1"), piece("P2"), piece("P3")];
    parts[0]!.width = 320; parts[0]!.height = 180;
    parts[1]!.width = 180; parts[1]!.height = 320;
    parts[2]!.width = 180; parts[2]!.height = 180;
    const s = settings();
    const offcuts = [{ id: "stock-1", material: "MDF", thickness: 15, width: 620, height: 600 }];
    const result = runNesting(parts, s, undefined, offcuts);
    const placements = result.sheets.flatMap((sh) => sh.items);
    expect(placements).toHaveLength(3);
    expect(new Set(placements.map((p) => p.instanceId)).size).toBe(3);
    expect(result.unplaced).toHaveLength(0);
    expect(validateNestingClearances(result, s.sheet, parts, s).issues).toHaveLength(0);
  });
});
