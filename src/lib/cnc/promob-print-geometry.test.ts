import { describe, expect, it } from "vitest";
import { generatedPrintLayout, printDimensionPlacement, printProjector } from "./promob-print-geometry";
import { buildAssemblyRuns, type ModuleOrientation } from "./technical-assembly";
import type { PrintView } from "./promob-print";
import type { Promob3DPart } from "./promob-3d";
import type { TechnicalModule } from "./technical-detailing";

function cabinet(id: string, x: number, y: number, z: number): TechnicalModule {
  const vertices: Promob3DPart["vertices"] = [];
  for (const a of [x, x + 600]) for (const b of [y, y + 570]) for (const c of [z, z + 740]) vertices.push([a, b, c]);
  const part: Promob3DPart = {
    id, moduleId: id, module: id, vertices, size: [600, 570, 740], name: id, description: "",
    material: "MDF", materialName: "MDF", edgeMaterial: "MDF", kind: "painel",
    color: [190, 194, 197], edgeColor: [190, 194, 197],
    dimensions: { WIDTH: "600", HEIGHT: "740", DEPTH: "570" },
  };
  return { id, label: id, panels: [{ part, reference: "P1", dimensions: [740, 600, 570], min: [x, y, z] }], features: [], origin: [x, y, z] };
}

describe("geração de pranchas a partir da cena Promob", () => {
  it("agrupa módulos adjacentes e separa fachadas voltadas para lados opostos", () => {
    const modules = [cabinet("A", 0, 0, 150), cabinet("B", 600, 0, 150), cabinet("C", 0, 1600, 150), cabinet("D", 0, 0, 1500)];
    const orientations = new Map<string, ModuleOrientation>(modules.map(({ id }) => [id, {
      front: id === "C" ? [0, 1] : [0, -1], cabinet: true,
    }]));
    const [main, second] = buildAssemblyRuns(modules, orientations, [{ text: "X", position: [300, 0, 1870], height: 90 }], [0]);
    expect(main?.modules.map(({ id }) => id)).toEqual(["A", "B", "D"]);
    expect(second?.modules.map(({ id }) => id)).toEqual(["C"]);
    expect(main?.labels.map(({ text }) => text)).toEqual(["X", "A", "B"]);

    const front = generatedPrintLayout(main!, "front");
    expect(front.dimensions.map(({ label }) => label)).toEqual(expect.arrayContaining(["1200", "2240", "600", "150", "740"]));
    expect(front.guideLines).toHaveLength(1);
    const detail = generatedPrintLayout(main!, "detail");
    expect(detail.dimensions.map(({ label }) => label)).toEqual(["1200", "570", "2240"]);
    expect(generatedPrintLayout(main!, "cover").dimensions).toEqual([]);
  });

  it("centraliza e escala uma elevação ortográfica com Y positivo para cima no modelo", () => {
    const view: PrintView = {
      box: { x: 10, y: 10, width: 277, height: 156 },
      camera: { target: [0, 0, 0], eye: [0, -4000, 0], up: [0, 0, 1], centerX: 0, centerY: 0, scale: 0.078 },
    };
    expect(printProjector(view)([1000, 0, 1000])).toEqual([226.5, 10, 4000]);
  });

  it("posiciona cotas com afastamento e texto legível", () => {
    const placement = printDimensionPlacement({
      start: [180, 130], end: [180, 40], label: "2710", angle: 162, offset: -10,
      textAngle: 270, tick: 2, extensions: true,
    });
    expect(placement.start[0]).toBeCloseTo(189.510565);
    expect(placement.start[1]).toBeCloseTo(126.909830);
    expect(placement.end[0]).toBeCloseTo(placement.start[0]);
    expect(placement.readableAngle).toBe(-90);
  });
});
