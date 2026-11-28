import { describe, expect, it, vi } from "vitest";
import { defaultProject } from "./demo";
import { withGrainGroup } from "./grain-groups";
import { areaWeightedUtilization, runNesting } from "./nesting";
import { nestInBackground } from "./nesting-background";
import { shapesClear } from "./nesting-shapes";
import { KEEP_BEST_NESTING, type NestingWorkerMessage } from "./nesting-task";
import { validateNestingClearances } from "./nesting-validation";
import { detectOffcuts } from "./offcuts";
import type { NestedSheet, Piece, PlacedPiece } from "./types";

const piece = (id: string, width: number, height: number, path?: [number, number][]): Piece => ({
  id, code: id, name: id, material: "MDF", thickness: 18, width, height, quantity: 1,
  grainDirection: "vertical", rotationLocked: true, face: "TOP",
  edgeBanding: { top: false, bottom: false, left: false, right: false },
  operations: [], origin: { file: "sintético", line: null, jsonPath: null },
  contour: path?.map(([x, y]) => ({ x, y })) ?? null,
});

const placed = (p: Piece, x: number, y: number): PlacedPiece => ({
  instanceId: p.id + "#1", pieceId: p.id, code: p.code,
  x, y, width: p.width!, height: p.height!, rotation: 0, copyIndex: 1,
});

describe("otimização da chapa e reaproveitamento", () => {
  it("encaixa peças côncavas e mantém as frentes alinhadas na mesma chapa", () => {
    const settings = defaultProject().settings;
    settings.sheet = { ...settings.sheet, width: 250, height: 382, margin: 15, gap: 12 };
    const u = piece("U", 220, 300, [[0, 0], [220, 0], [220, 300], [151, 300], [151, 50], [67, 50], [67, 300], [0, 300]]);
    const t = piece("T", 180, 190, [[43, 0], [103, 0], [103, 150], [180, 150], [180, 190], [0, 190], [0, 150], [43, 150]]);
    const grouped = withGrainGroup([u, t, piece("A", 24, 40), piece("B", 24, 40)], ["A", "B"], "frentes", settings);
    expect(grouped.error).toBeNull();
    const plan = runNesting(grouped.pieces, settings);
    expect(plan.sheets).toHaveLength(1);
    expect(plan.unplaced).toHaveLength(0);
    const positions = plan.sheets[0]!.items;
    const a = positions.find((p) => p.pieceId === "A")!, b = positions.find((p) => p.pieceId === "B")!;
    expect([a.rotation, b.rotation]).toEqual([0, 0]);
    expect(a.y).toBe(b.y);
    expect(b.x - a.x - a.width).toBeCloseTo(settings.sheet.gap);
    expect(validateNestingClearances(plan, settings.sheet, grouped.pieces, settings).issues).toHaveLength(0);
  });

  it("esvazia uma chapa recolocando peças de outras chapas", () => {
    const settings = defaultProject().settings;
    settings.sheet = { ...settings.sheet, width: 650, height: 920, margin: 10, gap: 7 };
    const dimensions = [[390, 610], [465, 115], [500, 590], [275, 470], [155, 110], [155, 180],
      [320, 370], [400, 630], [475, 405], [255, 390], [100, 655]];
    const pieces = dimensions.map(([w, h], i): Piece => ({
      ...piece(String(i), w!, h!), rotationLocked: false, grainDirection: "unknown",
    }));
    const plan = runNesting(pieces, settings, undefined, [], { advanced: true, timeLimitMs: 180 });
    expect(plan.sheets).toHaveLength(3);
    expect(plan.totalPieces).toBe(pieces.length);
    expect(validateNestingClearances(plan, settings.sheet, pieces, settings).issues).toHaveLength(0);
  });

  it("pondera o aproveitamento pela área de uma chapa inteira e de um retalho", () => {
    expect(areaWeightedUtilization([{ usableArea: 900, usedArea: 450 }, { usableArea: 100, usedArea: 100 }])).toBe(55);
  });

  it("recupera um retângulo de um recorte aberto com folga para a ferramenta", () => {
    const settings = defaultProject().settings;
    settings.sheet = { ...settings.sheet, width: 1230, height: 1230, margin: 15, gap: 7 };
    const p = piece("U", 1200, 1200, [[0, 0], [1200, 0], [1200, 1200], [1000, 1200], [1000, 200], [200, 200], [200, 1200], [0, 1200]]);
    const item = placed(p, 15, 15);
    const sheet: NestedSheet = { ...settings.sheet, index: 1, items: [item], usedArea: 0, usableArea: 1440000, utilization: 0 };
    expect(detectOffcuts([sheet], settings.sheet)).toHaveLength(0);
    const options = { settings, pieces: new Map([[p.id, p]]) };
    const detected = detectOffcuts([sheet], settings.sheet, options);
    expect(detected).toHaveLength(1);
    const offcut = detected[0]!;
    expect(offcut.width * offcut.height).toBeGreaterThan(740000);
    expect(shapesClear(item, p, placed(piece("retalho", offcut.width, offcut.height), offcut.x, offcut.y),
      piece("retalho", offcut.width, offcut.height), settings, 14)).toBe(true);
    settings.defaultToolDiameter = 12;
    const largerTool = detectOffcuts([sheet], settings.sheet, options)[0]!;
    expect(largerTool.width).toBeLessThan(offcut.width);
  });
});

it("encerrar a busca reaproveita o primeiro plano conferido e termina o worker", async () => {
  const settings = defaultProject().settings;
  const pieces = [piece("P", 300, 300)];
  const result = runNesting(pieces, settings);
  const controller = new AbortController();
  const terminate = vi.fn();
  class TestWorker {
    onmessage?: (event: { data: NestingWorkerMessage }) => void;
    terminate = terminate;
    postMessage() {
      this.onmessage?.({ data: { type: "checkpoint", result } });
      controller.abort(KEEP_BEST_NESTING);
    }
  }
  vi.stubGlobal("Worker", TestWorker);
  try {
    await expect(nestInBackground({ pieces, settings, offcuts: [] }, undefined, controller.signal)).resolves.toEqual(result);
    expect(terminate).toHaveBeenCalledOnce();
  } finally {
    vi.unstubAllGlobals();
  }
});
