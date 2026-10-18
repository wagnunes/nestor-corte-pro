import { describe, expect, it } from "vitest";
import { defaultProject } from "../demo";
import { TEST_CNC_SETTINGS } from "./test-tools";
import { exportSheetTap } from "./cnc-exporter";
import { mapSheetOperations } from "./operation-mapper";
import { pieceContourProblem, throughCutouts } from "../nesting-shapes";
import { validateProject } from "../validation";
import { generatePieceDxf, analyzeFullPlanDxfDepth } from "../dxf";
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

  it("peça 6622: descarta furos da Face B sem bloquear CNC e conserva os dados originais", () => {
    const { settings, piece, sheet } = fixture();
    piece.code = "6622";
    piece.operations = [
      { ...hole(piece, 8, 10), id: "face-a", face: "TOP" },
      { ...hole(piece, 8, 10), id: "face-b", x: 140, face: "BOTTOM" },
    ];
    const result = exportSheetTap(sheet, [piece], settings);
    expect(result.text).not.toBeNull();
    expect(result.issues.some((i) => i.level === "ERROR")).toBe(false);
    expect(result.ops.some((o) => o.operationId === "face-a")).toBe(true);
    expect(result.ops.some((o) => o.operationId === "face-b")).toBe(false);
    expect(piece.operations.find((o) => o.id === "face-b")?.face).toBe("BOTTOM");
  });

  it("não desenha nem valida operação B descartada em DXF, nesting ou relatórios", () => {
    const { settings, piece, sheet } = fixture();
    piece.operations = [
      { ...hole(piece, 8, 10), id: "A", face: "TOP", x: 80 },
      { ...hole(piece, 60, null), id: "B", face: "BOTTOM", x: 120 },
    ];
    const isolated = generatePieceDxf(piece);
    const onlyA = generatePieceDxf({ ...piece, operations: piece.operations.filter((o) => o.face === "TOP") });
    expect(isolated).toBe(onlyA);
    expect(throughCutouts({ ...piece, operations: [{ ...hole(piece, 60, 18, "THROUGH_HOLE"), face: "BOTTOM" }] }, settings)).toEqual([]);
    const report = analyzeFullPlanDxfDepth([sheet], [piece], settings);
    expect(report.missingDepthOperations.find((o) => o.operationId === "B")).toBeUndefined();
    expect(validateProject([piece], settings, [], null).issues.some((i) => i.operationId === "B")).toBe(false);
    const result = exportSheetTap(sheet, [piece], settings);
    expect(result.text).not.toBeNull();
    expect(result.ops.some((op) => op.operationId === "B")).toBe(false);
  });

  it("peça 14635: percurso L reproduz as coordenadas do TAP fornecido sem duplicar o perfil", () => {
    // Derivado das coordenadas geométricas do TAP enviado, sem armazenar o programa de máquina.
    // T4 trabalha com compensação aparente de raio 4 mm (confirmar ferramenta física Ø8).
    const { settings, piece, sheet } = fixture();
    piece.id = "14635";
    piece.code = "14635";
    piece.material = "Jequitiba Trend";
    piece.thickness = 25;
    piece.width = 1570;
    piece.height = 1530;
    piece.contour = [
      { x: 0, y: 960 }, { x: 0, y: 1530 }, { x: 1570, y: 1530 },
      { x: 1570, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 960 },
    ];
    const importedProfile: CNCOperation = {
      id: "contour-source", pieceId: piece.id, type: "OUTER_CUT",
      x: 0, y: 0, width: 1570, height: 1530,
      diameter: null, depth: 25, angle: null, face: "TOP", tool: null,
      metadata: { contour: true },
    };
    piece.operations = [importedProfile];
    sheet.width = 1840;
    sheet.height = 2740;
    sheet.thickness = 25;
    sheet.material = piece.material;
    sheet.items = [{
      ...sheet.items[0]!, pieceId: piece.id, code: piece.code,
      x: 15, y: 15, width: 1570, height: 1530,
    }];
    const tool = {
      number: 4, description: "FRESA 8MM CORTE",
      diameter: 8, spindle: 21000, feed: 6000, plungeFeed: 2000, passDepth: 0,
    };
    settings.cnc = {
      ...TEST_CNC_SETTINGS,
      tools: [...TEST_CNC_SETTINGS.tools.filter((t) => t.number !== 4), tool],
      toolByLayer: { "01_CORTE": 4 },
      thickCutTool: null,
      safeZ: 30, // chapa de 25 mm: altura de segurança acima da superfície
    };
    settings.cutDepthMode = "PIECE_THICKNESS";
    const result = mapSheetOperations(sheet, [piece], settings, settings.cnc);
    expect(result.issues.filter((i) => i.level === "ERROR")).toEqual([]);
    const profile = result.ops.filter((op) => op.pieceCode === "14635" && op.kind === "OUTER_CUT");
    expect(profile).toHaveLength(1);
    expect(profile[0]!.tool).toBe(4);
    expect(profile[0]!.depth).toBe(25);
    expect(profile[0]!.zCut).toBeCloseTo(-0.2);
    const path = profile[0]!.paths[0]!;
    const vertices = [path.start, ...path.segs];
    expect(Math.min(...vertices.map((p) => p.x))).toBeCloseTo(11, 2);
    expect(Math.max(...vertices.map((p) => p.x))).toBeCloseTo(1589, 2);
    expect(Math.min(...vertices.map((p) => p.y))).toBeCloseTo(11, 2);
    expect(Math.max(...vertices.map((p) => p.y))).toBeCloseTo(1549, 2);
    expect(vertices.some((p) => Math.abs(p.x - 1011) < 0.02 && Math.abs(p.y - 971) < 0.02)).toBe(true);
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
