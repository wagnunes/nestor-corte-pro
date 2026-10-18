import { describe, expect, it } from "vitest";
import { defaultProject } from "../demo";
import { TEST_CNC_SETTINGS } from "./test-tools";
import { exportSheetTap } from "./cnc-exporter";
import { mapSheetOperations } from "./operation-mapper";
import { pieceContourProblem, throughCutouts } from "../nesting-shapes";
import { validateProject } from "../validation";
import type { CNCOperation, NestedSheet, Piece, ProjectSettings } from "../types";

function fixture() {
  const settings: ProjectSettings = {
    ...defaultProject().settings,
    cnc: { ...TEST_CNC_SETTINGS, innerCutStockAllowance: 0 },
    sheet: { ...defaultProject().settings.sheet, width: 500, height: 500, margin: 15, gap: 7, thickness: 18 },
  };
  const piece: Piece = {
    id: "p1", code: "C1", name: "TESTE", material: "MDF", thickness: 18,
    width: 200, height: 200, quantity: 1, grainDirection: "none", rotationLocked: false,
    edgeBanding: { top: false, bottom: false, left: false, right: false },
    face: "TOP", origin: { file: "teste", line: 1, jsonPath: null }, operations: [],
  };
  const sheet: NestedSheet = {
    index: 1, width: 500, height: 500, thickness: 18, material: "MDF",
    items: [{ instanceId: "i1", pieceId: "p1", code: "C1", x: 30, y: 30, width: 200, height: 200, rotation: 0, copyIndex: 0 }],
    usedArea: 40000, usableArea: 220900, utilization: 18,
  };
  return { settings, piece, sheet };
}
function hole(piece: Piece, diameter: number, depth: number | null, type: CNCOperation["type"] = "HOLE"): CNCOperation {
  return { id: "furo", pieceId: piece.id, type, x: 100, y: 100,
    width: null, height: null, diameter, depth, angle: null, face: "TOP", tool: null, metadata: {} };
}
function pathBounds(path: { start: { x: number; y: number }; segs: { x: number; y: number }[] }) {
  const points = [path.start, ...path.segs];
  return {
    xmin: Math.min(...points.map((p) => p.x)), xmax: Math.max(...points.map((p) => p.x)),
    ymin: Math.min(...points.map((p) => p.y)), ymax: Math.max(...points.map((p) => p.y)),
  };
}

describe("regressão geométrica de usinagem CNC", () => {
  it("Ø60 a 10 mm em MDF18 é POCKET cego: Z8, não passante e sem vazio no nesting", () => {
    const { settings, piece, sheet } = fixture();
    piece.operations = [hole(piece, 60, 10, "BLIND_HOLE")];
    const tap = exportSheetTap(sheet, [piece], settings);
    const op = tap.ops.find((o) => o.operationId === "furo");
    expect(tap.issues.filter((i) => i.level === "ERROR")).toEqual([]);
    expect(tap.text).not.toBeNull();
    expect(op?.kind).toBe("POCKET");
    expect(op?.depth).toBe(10);
    expect(op?.zCut).toBe(8);
    expect(op?.paths.length).toBeGreaterThan(0);
    expect(op?.paths[0]?.segs.length).toBeGreaterThan(30);
    expect(throughCutouts(piece, settings)).toEqual([]);
  });

  it("Ø60 passante em MDF18 corta apenas na profundidade explicitada e cria vazio físico", () => {
    const { settings, piece, sheet } = fixture();
    piece.operations = [hole(piece, 60, 18, "THROUGH_HOLE")];
    const tap = exportSheetTap(sheet, [piece], settings);
    const op = tap.ops.find((o) => o.operationId === "furo");
    expect(tap.text).not.toBeNull();
    expect(op?.kind).toBe("INNER_CUT");
    expect(op?.depth).toBe(18);
    expect(op?.zCut).toBeCloseTo(-0.2);
    expect(op?.nominalPaths?.[0]?.segs[0]?.kind).toBe("arc");
    expect(throughCutouts(piece, settings).length).toBe(1);
  });

  it("impede profundidades contraditórias ou não informadas", () => {
    for (const [type, depth] of [["THROUGH_HOLE", 10], ["BLIND_HOLE", 18], ["HOLE", null]] as const) {
      const { settings, piece, sheet } = fixture();
      piece.operations = [hole(piece, 60, depth, type)];
      expect(exportSheetTap(sheet, [piece], settings).text).toBeNull();
    }
  });

  it("compensa círculos Ø60 pelo raio real da fresa Ø6 ou Ø10, com sobremetal separado", () => {
    for (const [toolD, allowance, expectedRadius] of [[6, 0, 27], [10, 0, 25], [10, 0.5, 24.5]] as const) {
      const { settings, piece, sheet } = fixture();
      piece.operations = [hole(piece, 60, 18, "THROUGH_HOLE")];
      settings.cnc = { ...TEST_CNC_SETTINGS,
        tools: TEST_CNC_SETTINGS.tools.map((t) => t.number === 3 ? { ...t, diameter: toolD } : t),
        toolByLayer: { "05_RECORTES": 3 }, // a ferramenta de teste Ø6/Ø10 deve ser a selecionada
        innerCutOffset: 3, // campo antigo não pode alterar a compensação
        innerCutStockAllowance: allowance,
      };
      const mapped = mapSheetOperations(sheet, [piece], settings, settings.cnc);
      const op = mapped.ops.find((o) => o.operationId === "furo")!;
      expect(mapped.issues.filter((i) => i.level === "ERROR")).toEqual([]);
      expect(op.kind).toBe("INNER_CUT");
      expect(op.paths[0]!.start.x).toBeCloseTo(130 + expectedRadius, 3);
    }
  });

  it("recorte retangular passante compensa pela fresa e o parcial vira pocket", () => {
    for (const depth of [10, 18]) {
      const { settings, piece, sheet } = fixture();
      piece.operations = [{
        id: "rec", pieceId: piece.id, type: "RECESS",
        x: 40, y: 40, width: 100, height: 60, diameter: null,
        depth, angle: null, face: "TOP", tool: null, metadata: {},
      }];
      const result = mapSheetOperations(sheet, [piece], settings, settings.cnc!);
      expect(result.issues.filter((i) => i.level === "ERROR")).toEqual([]);
      const op = result.ops.find((o) => o.operationId === "rec")!;
      expect(op.depth).toBe(depth);
      expect(op.kind).toBe(depth === 10 ? "POCKET" : "INNER_CUT");
      expect(op.zCut).toBeCloseTo(depth === 10 ? 8 : -0.2);
      if (depth === 18) {
        const b = pathBounds(op.paths[0]!);
        expect(b.xmin).toBeCloseTo(73, 2);
        expect(b.xmax).toBeCloseTo(167, 2);
      }
    }
  });

  it("contorno L válido é usado no corte externo em vez do retângulo", () => {
    const { settings, piece, sheet } = fixture();
    piece.contour = [
      { x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 80 },
      { x: 80, y: 80 }, { x: 80, y: 200 }, { x: 0, y: 200 },
    ];
    expect(pieceContourProblem(piece)).toBeNull();
    expect(validateProject([piece], settings, [], null).issues.some((i) => i.code.startsWith("CONTOUR_"))).toBe(false);
    const mapped = mapSheetOperations(sheet, [piece], settings, settings.cnc!);
    const external = mapped.ops.find((o) => o.kind === "OUTER_CUT" && o.operationId === null)!;
    expect(external.paths[0]!.segs.length).toBeGreaterThan(4);
  });

  it("contorno real auto-intersectante é erro de fabricação sem fallback no TAP", () => {
    const { settings, piece, sheet } = fixture();
    piece.contour = [
      { x: 0, y: 0 }, { x: 200, y: 200 }, { x: 200, y: 0 }, { x: 0, y: 200 },
    ];
    expect(pieceContourProblem(piece)?.code).toBe("CONTOUR_SELF_INTERSECT");
    expect(validateProject([piece], settings, [], null).issues.some((i) => i.code === "CONTOUR_SELF_INTERSECT")).toBe(true);
    expect(exportSheetTap(sheet, [piece], settings).text).toBeNull();
  });

  it("bloqueia TAP se a espessura da chapa difere da peça", () => {
    const { settings, piece, sheet } = fixture();
    sheet.thickness = 25;
    const result = exportSheetTap(sheet, [piece], settings);
    expect(result.text).toBeNull();
    expect(result.issues.some((i) => i.level === "ERROR" && i.message.includes("difere da chapa"))).toBe(true);
  });

  it("não omite silenciosamente operação usinada na face inferior", () => {
    const { settings, piece, sheet } = fixture();
    piece.operations = [{ ...hole(piece, 8, 10), face: "BOTTOM" }];
    const result = exportSheetTap(sheet, [piece], settings);
    expect(result.text).toBeNull();
    expect(result.issues.some((i) => i.level === "ERROR" && i.message.includes("face inferior"))).toBe(true);
  });

  it("contorno real fora das dimensões é bloqueado sem correção automática", () => {
    const { settings, piece, sheet } = fixture();
    piece.contour = [
      { x: 0, y: 0 }, { x: 201, y: 0 }, { x: 201, y: 200 }, { x: 0, y: 200 },
    ];
    expect(pieceContourProblem(piece)?.code).toBe("CONTOUR_OUT_OF_BOUNDS");
    expect(exportSheetTap(sheet, [piece], settings).text).toBeNull();
  });
});
