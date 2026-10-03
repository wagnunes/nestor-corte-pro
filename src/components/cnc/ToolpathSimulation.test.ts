import { describe, expect, it } from "vitest";
import { defaultProject } from "@/lib/cnc/demo";
import { TEST_CNC_SETTINGS, TEST_CNC_TOOLS } from "@/lib/cnc/cnc/test-tools";
import { applyAxisLock, innerCutComparisons, measurementReadout, motionCategory, simulationFootprints, simulationMotions, simulationSequence, smallPiecePasses, snapAxisAlignment, snapMeasurementPoint, zoomViewAt } from "./ToolpathSimulation";
import type { SheetTapResult } from "@/lib/cnc/cnc/cnc-exporter";
import type { CncMove, CncOperation } from "@/lib/cnc/cnc/types";
import { generateTap } from "@/lib/cnc/cnc/tap-generator";
import { RaizenPostProcessor } from "@/lib/cnc/cnc/raizen-post";
import type { SheetOrigin } from "@/lib/cnc/coordinates";

describe("simulação dos movimentos do TAP", () => {
  it.each(["bl", "br", "tl", "tr"] as SheetOrigin[])("alinha rápidos, furos, cortes e arcos com a chapa na origem %s sem mudar o TAP", (origin) => {
    const sheet = { width: 300, height: 400, origin };
    const ops: CncOperation[] = [
      { id: "hole", kind: "DRILL", layer: "FUROS", pieceCode: "P1", operationId: null, tool: 1, depth: 10, zCut: 8, diameter: 5, point: { x: 60, y: 90 }, paths: [] },
      { id: "cut", kind: "OUTER_CUT", layer: "CORTE", pieceCode: "P1", operationId: null, tool: 3, depth: 18, zCut: -0.2, diameter: null, paths: [{ start: { x: 100, y: 150 }, closed: false, segs: [{ kind: "line", x: 180, y: 150 }, { kind: "arc", x: 100, y: 150, cx: 140, cy: 150, cw: false }] }] },
    ];
    const emitted = generateTap(ops, { ...TEST_CNC_SETTINGS, sheetOrigin: origin, rampEnabled: false }, RaizenPostProcessor, sheet);
    const originalText = emitted.text;
    const motions = simulationMotions(emitted.moves, TEST_CNC_TOOLS, sheet);
    expect(emitted.text).toBe(originalText);
    expect(motions[0]?.points.at(-1)).toEqual({ x: 60, y: 90 });
    expect(motions.find((m) => m.operationId === "hole" && m.g === "G1")?.points.at(-1)).toEqual({ x: 60, y: 90 });
    expect(motions.find((m) => m.operationId === "cut" && m.g === "G00")?.points.at(-1)).toEqual({ x: 100, y: 150 });
    const line = motions.find((m) => m.operationId === "cut" && m.g === "G1" && m.distance > 0);
    expect(line?.points.at(-1)).toEqual({ x: 180, y: 150 });
    const arc = motions.find((m) => m.g === "G2" || m.g === "G3");
    expect(arc?.points[0]).toEqual({ x: 180, y: 150 });
    expect(arc?.points.at(-1)).toEqual({ x: 100, y: 150 });
    expect(arc?.points[Math.floor((arc.points.length - 1) / 2)]?.y).toBeGreaterThan(150);
    expect(simulationFootprints(motions, TEST_CNC_TOOLS, 18, motions.at(-1)?.end ?? 0).some((footprint) => footprint.point && footprint.points[0]?.x === 60 && footprint.points[0]?.y === 90)).toBe(true);
  });

  it("distingue furação vertical, interpolada, cortes e deslocamentos sem corte", () => {
    const moves: CncMove[] = [
      { g: "G00", x: 10, y: 20, z: 20, tool: 1, kind: "DRILL", operationId: "f1" },
      { g: "G1", x: 10, y: 20, z: 8, tool: 1, kind: "DRILL", operationId: "f1" },
      { g: "G3", x: 20, y: 20, fromX: 10, fromY: 20, i: 5, j: 0, tool: 8, kind: "BORE", operationId: "f2" },
      { g: "G1", x: 30, y: 20, z: 8, tool: 3, kind: "OUTER_CUT", operationId: "c1" },
    ];
    const motions = simulationMotions(moves, TEST_CNC_TOOLS);
    expect(motions.map(motionCategory)).toEqual(["rapid", "hole", "hole", "cut"]);
    expect(motions[1]?.distance).toBe(0);
    const footprints = simulationFootprints(motions, TEST_CNC_TOOLS, 15, motions.at(-1)?.end ?? 0);
    expect(footprints.map((f) => [f.category, f.point])).toEqual([["hole", true], ["hole", false], ["cut", false]]);
  });

  it("navega pelas operações na mesma ordem dos movimentos emitidos, sem duplicar passadas", () => {
    const op = (id: string, kind: CncOperation["kind"]): CncOperation => ({ id, kind, layer: "01_CORTE", pieceCode: id, operationId: null, tool: 3, depth: 15, zCut: -0.2, diameter: null, paths: [] });
    const ops = [op("c1", "OUTER_CUT"), op("f1", "DRILL")];
    const moves: CncMove[] = [
      { g: "G00", x: 10, y: 10, z: 20, tool: 1, operationId: "f1", kind: "DRILL" },
      { g: "G1", x: 10, y: 10, z: 5, tool: 1, operationId: "f1", kind: "DRILL" },
      { g: "G00", x: 20, y: 20, z: 20, tool: 3, operationId: "c1", kind: "OUTER_CUT" },
      { g: "G1", x: 40, y: 20, z: 1, tool: 3, operationId: "c1", kind: "OUTER_CUT", pass: 1 },
      { g: "G1", x: 40, y: 20, z: -0.2, tool: 3, operationId: "c1", kind: "OUTER_CUT", pass: 2 },
    ];
    const motions = simulationMotions(moves, TEST_CNC_TOOLS);
    expect(simulationSequence(motions, ops)).toEqual([
      { id: "f1", kind: "DRILL", code: "f1", tool: 1, start: motions[0]?.start },
      { id: "c1", kind: "OUTER_CUT", code: "c1", tool: 3, start: motions[2]?.start },
    ]);
  });
  it("separa as duas passadas por instância e por operação sem confundir códigos iguais", () => {
    const operation = (id: string, instanceId: string): CncOperation => ({ id, instanceId, kind: "OUTER_CUT", layer: "01_CORTE", pieceCode: "1401", operationId: null, tool: 3, depth: 15, zCut: -0.2, diameter: null, small: true, levels: [1, -0.2], paths: [] });
    const ops = [operation("op1", "copia1"), operation("op2", "copia2")];
    const moves: CncMove[] = [
      { g: "G00", x: 0, y: 0, z: 20, tool: 3, operationId: "op1" },
      { g: "G1", x: 0, y: 0, z: 1, tool: 3, operationId: "op1", pass: 1 },
      { g: "G1", x: 50, y: 0, z: 1, tool: 3, operationId: "op1", pass: 1 },
      { g: "G1", x: 0, y: 0, z: -0.2, tool: 3, operationId: "op1", pass: 2 },
      { g: "G1", x: 50, y: 0, z: -0.2, tool: 3, operationId: "op1", pass: 2 },
      { g: "G1", x: 70, y: 0, z: 1, tool: 3, operationId: "op2", pass: 1 },
      { g: "G1", x: 70, y: 0, z: -0.2, tool: 3, operationId: "op2", pass: 2 },
    ];
    const motions = simulationMotions(moves, TEST_CNC_TOOLS);
    const passes = smallPiecePasses(ops, motions);
    expect(passes.map((p) => [p.instanceId, p.pass, p.z])).toEqual([["copia1", 1, 1], ["copia1", 2, -0.2], ["copia2", 1, 1], ["copia2", 2, -0.2]]);
    expect(passes[1]?.start).toBe(motions[3]?.start);
    expect(passes[0]?.start).toBe(motions[1]?.start);
    expect(smallPiecePasses([{ ...ops[0]!, levels: [] }, ops[1]!], motions)).toHaveLength(2);
    expect(smallPiecePasses([], motions)).toEqual([]);
  });
  it("preserva rápidos, mergulhos verticais, linhas e círculo em dois arcos", () => {
    const moves: CncMove[] = [
      { g: "G00", x: 100, y: 200, z: 20.08, tool: 1 },
      { g: "G1", x: 100, y: 200, z: 14, tool: 1, f: 600 },
      { g: "G00", x: 110, y: 200, z: 20.08, tool: 8 },
      { g: "G1", x: 110, y: 200, z: 2, tool: 8, f: 500 },
      { g: "G3", x: 90, y: 200, fromX: 110, fromY: 200, i: -10, j: 0, tool: 8 },
      { g: "G3", x: 110, y: 200, fromX: 90, fromY: 200, i: 10, j: 0, tool: 8 },
    ];
    const motions = simulationMotions(moves, TEST_CNC_SETTINGS.tools);
    expect(motions).toHaveLength(moves.length);
    const [, plunge, rapid, , firstArc, secondArc] = motions;
    if (!plunge || !rapid || !firstArc || !secondArc) throw new Error("Movimentos incompletos");
    expect(plunge.distance).toBe(0);
    expect(plunge.z).toBe(14);
    expect(rapid.rapid).toBe(true);
    expect(firstArc.points[0]).toEqual({ x: 110, y: 200 });
    expect(firstArc.points.at(-1)).toEqual({ x: 90, y: 200 });
    expect(firstArc.distance).toBeCloseTo(10 * Math.PI);
    expect(secondArc.end).toBeGreaterThan(firstArc.end);
    expect(secondArc.points.at(-1)).toEqual({ x: 110, y: 200 });
  });

  it("usa o diâmetro de cada ferramenta para a marca usinada, sem marcar rápidos nem ar acima da chapa", () => {
    const tools = TEST_CNC_TOOLS;
    const moves: CncMove[] = [
      { g: "G00", x: 10, y: 10, z: 20, tool: 1 },
      { g: "G1", x: 10, y: 10, z: 18, tool: 1, f: 600 },
      { g: "G1", x: 10, y: 10, z: 16, tool: 1 },
      { g: "G1", x: 30, y: 10, z: 16, tool: 1 },
      { g: "G00", x: 30, y: 10, z: 20, tool: 8 },
      { g: "G1", x: 30, y: 10, z: 16, tool: 8 },
      { g: "G1", x: 50, y: 10, z: 16, tool: 8 },
    ];
    const motions = simulationMotions(moves, tools);
    expect(simulationFootprints(motions, tools, 18, motions[1]?.end ?? 0)).toHaveLength(0);
    const footprints = simulationFootprints(motions, tools, 18, motions.at(-1)?.end ?? 0);
    expect(footprints.map((p) => p.diameter)).toEqual([5, 5, 6, 6]);
    expect(footprints.map((p) => p.point)).toEqual([true, false, true, false]);
    expect(simulationFootprints(motions, tools, null, motions.at(-1)?.end ?? 0)).toEqual([]);
  });

  it("compara o contorno nominal com a trajetória compensada 3 mm para dentro", () => {
    const result = {
      ops: [{
        id: "inner-1", kind: "INNER_CUT", layer: "05_RECORTES", pieceCode: "P1", operationId: "r1",
        tool: 3, depth: 18, zCut: -0.2, diameter: null,
        nominalPaths: [{ start: { x: 10, y: 10 }, segs: [{ kind: "line", x: 210, y: 10 }, { kind: "line", x: 210, y: 160 }, { kind: "line", x: 10, y: 160 }, { kind: "line", x: 10, y: 10 }], closed: true }],
        paths: [{ start: { x: 13, y: 13 }, segs: [{ kind: "line", x: 207, y: 13 }, { kind: "line", x: 207, y: 157 }, { kind: "line", x: 13, y: 157 }, { kind: "line", x: 13, y: 13 }], closed: true }],
      }],
    } as SheetTapResult;
    const [comparison] = innerCutComparisons(result);
    expect(comparison?.nominal).toEqual([{ x: 10, y: 10 }, { x: 210, y: 10 }, { x: 210, y: 160 }, { x: 10, y: 160 }, { x: 10, y: 10 }]);
    expect(comparison?.compensated[0]).toEqual({ x: 13, y: 13 });
    expect(comparison?.dimension?.nominal.y).toBe(10);
    expect(comparison?.dimension?.compensated.y).toBe(13);
  });

  it("calcula distância, deltas e ângulo nas coordenadas reais da chapa", () => {
    expect(measurementReadout({ x: 10, y: 20 }, { x: 13, y: 24 })).toEqual({ distance: 5, dx: 3, dy: 4, angle: 53.13010235415598 });
  });

  it("encaixa precisamente na projeção mais próxima de um segmento", () => {
    const snapped = snapMeasurementPoint({ x: 32.4, y: 6 }, [{ a: { x: 0, y: 5 }, b: { x: 100, y: 5 } }], 2);
    expect(snapped.snapped).toBe(true);
    expect(snapped.point).toEqual({ x: 32.4, y: 5 });
    expect(snapMeasurementPoint({ x: 32.4, y: 8 }, [{ a: { x: 0, y: 5 }, b: { x: 100, y: 5 } }], 2).snapped).toBe(false);
  });

  it("trava o ponto no eixo horizontal ou vertical a partir da âncora", () => {
    const anchor = { x: 10, y: 20 };
    expect(applyAxisLock(anchor, { x: 55, y: 77 }, "h")).toEqual({ x: 55, y: 20 });
    expect(applyAxisLock(anchor, { x: 55, y: 77 }, "v")).toEqual({ x: 10, y: 77 });
    expect(applyAxisLock(anchor, { x: 55, y: 77 }, "free")).toEqual({ x: 55, y: 77 });
  });

  it("atrai o ponto para o alinhamento horizontal ou vertical dentro da tolerância", () => {
    const anchor = { x: 10, y: 20 };
    expect(snapAxisAlignment(anchor, { x: 55, y: 21.5 }, 2)).toEqual({ point: { x: 55, y: 20 }, axis: "h" });
    expect(snapAxisAlignment(anchor, { x: 11, y: 90 }, 2)).toEqual({ point: { x: 10, y: 90 }, axis: "v" });
    expect(snapAxisAlignment(anchor, { x: 55, y: 90 }, 2)).toEqual({ point: { x: 55, y: 90 }, axis: null });
  });

  it("mantém o ponto indicado imóvel ao aproximar e afastar a vista", () => {
    const base = { x: -35, y: -35, w: 1910, h: 2810 };
    const anchor = { x: 420, y: 900 };
    const zoomed = zoomViewAt(base, base, 1.25, anchor);
    const beforeX = (anchor.x - base.x) / base.w;
    const beforeY = (anchor.y - base.y) / base.h;
    expect((anchor.x - zoomed.x) / zoomed.w).toBeCloseTo(beforeX);
    expect((anchor.y - zoomed.y) / zoomed.h).toBeCloseTo(beforeY);
    expect(zoomed.w).toBeCloseTo(1528);
    expect(zoomViewAt(zoomed, base, 0.8, anchor)).toEqual(base);
  });

  it("limita o zoom sem deslocar o ponto indicado", () => {
    const base = { x: 0, y: 0, w: 1000, h: 1500 };
    const closest = zoomViewAt(base, base, 100, { x: 500, y: 750 });
    expect(closest).toEqual({ x: 487.5, y: 731.25, w: 25, h: 37.5 });
    const farthest = zoomViewAt(base, base, 0.01, { x: 500, y: 750 });
    expect(farthest).toEqual({ x: -2000, y: -3000, w: 5000, h: 7500 }); // 20% do zoom base
  });
});
