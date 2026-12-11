import { describe, expect, it } from "vitest";
import { printDimensionPlacement, printProjector } from "./promob-print-geometry";
import { promobRtfText } from "./promob-print";
import type { PrintView } from "./promob-print";

describe("pranchas salvas no Promob", () => {
  it("mantém a escala ortográfica nos eixos da folha e o sentido vertical", () => {
    const view: PrintView = {
      box: { x: 10, y: 10, width: 277, height: 156 },
      camera: {
        target: [0, 0, 0], eye: [0, -4000, 0], up: [0, 0, 1],
        left: -1000, right: 1000, bottom: -1000, top: 1000, fov: 45, perspective: false,
      },
      hidden: new Set(), hiddenLayers: new Set(),
    };
    const project = printProjector(view);
    expect(project([0, 0, 0])).toEqual([148.5, 88, 4000]);
    expect(project([1000, 0, 1000])).toEqual([226.5, 10, 4000]);
  });

  it("preserva a direção, o afastamento e o texto gravados nas cotas", () => {
    const placement = printDimensionPlacement({
      start: [180, 130], end: [180, 40], label: "2710", angle: 162, offset: -10,
      textAngle: 270, tick: 2, extensions: true,
    });
    expect(placement.start[0]).toBeCloseTo(189.510565);
    expect(placement.start[1]).toBeCloseTo(126.909830);
    expect(placement.end[0]).toBeCloseTo(placement.start[0]);
    expect(placement.readableAngle).toBe(-90);
  });

  it("recupera o conteúdo textual do carimbo em RTF do Promob", () => {
    expect(promobRtfText(String.raw`{\rtf1\ansi{\fonttbl{\f0 Arial;}}\pard\cf1\f0\fs28 Observa\'e7\'e3o\cf0\fs17\par}`))
      .toBe("Observação");
    expect(promobRtfText(String.raw`{\rtf1\ansi\pard\f0 J\u227?o\par}`)).toBe("Jão");
  });
});
