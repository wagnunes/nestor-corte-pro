import { describe, expect, it } from "vitest";
import fixture from "./__fixtures__/lavanderia-original-dimensions.json";
import { originalAxisMeasure, originalDimensionsForElevation, originalPrintNumber, pointOnTechnicalFace, sanitizeOriginalPrintXml, type OriginalDimension } from "./promob-original-print";
import { assemblyBounds, buildAssemblyRuns, type AssemblyRun } from "./technical-assembly";
import { installationSection, sectionContours } from "./technical-installation";
import { generatedPrintLayout, printProjector } from "./promob-print-geometry";
import type { Promob3DPart } from "./promob-3d";
import type { TechnicalModule } from "./technical-detailing";

const originals: OriginalDimension[] = fixture.map((item) => {
  const base = item as Omit<OriginalDimension, "measured" | "declared">;
  return { ...base, measured: originalAxisMeasure(base.axis, base.start3d, base.end3d), declared: originalPrintNumber(base.drawing.label) };
});
function panel(id: string, x: number, y: number, z: number, w = 600, d = 570, h = 18): Promob3DPart {
  const vertices: Promob3DPart["vertices"] = [];
  for (const a of [x, x + w]) for (const b of [y, y + d]) for (const c of [z, z + h]) vertices.push([a, b, c]);
  return { id, moduleId: id, module: id, vertices, size: [w, d, h], name: id, description: "", kind: "painel",
    material: "MDF", materialName: "MDF", edgeMaterial: "MDF", color: [190, 190, 190], edgeColor: [190, 190, 190],
    dimensions: { WIDTH: String(w), HEIGHT: String(h), DEPTH: String(d) } };
}
function run(parts: Promob3DPart[], facing: [number, number] = [0, -1]): AssemblyRun {
  return { name: "Teste", facing, bounds: assemblyBounds(parts, facing), modules: [], parts, cabinetBounds: [], labels: [] };
}
function module(part: Promob3DPart): TechnicalModule {
  return { id: part.id, code: part.id, label: part.id, panels: [{ part, reference: part.id, dimensions: [600, 570, 18], min: [0, 0, 0] }], features: [], origin: [0, 0, 0] };
}

describe("cotas originais Promob e fidelidade das vistas", () => {
  it("preserva as 11 cotas reais da Lavanderia e mede LinearX/Y/Z, não a diagonal", () => {
    expect(originals.map(({ drawing }) => drawing.label)).toEqual(["1447", "548", "694", "558", "1018", "100", "718", "728", "750", "150", "145"]);
    originals.forEach((item) => expect(item.measured).toBeCloseTo(item.declared!, 3));
    expect(originals[0]!.measured).toBeCloseTo(1447.0001, 4);
    expect(Math.hypot(...originals[0]!.start3d.map((v, i) => v - originals[0]!.end3d[i]!))).toBeGreaterThan(1454);
  });
  it("lê vírgula decimal, negativos e notação científica sem inventar valores", () => {
    expect(originalPrintNumber("-1,34774E-13")).toBe(-1.34774e-13);
    expect(originalPrintNumber("1245,275")).toBe(1245.275);
    for (const value of [null, "", "1.200,00", "12 mm", "Infinity", "abc"]) expect(originalPrintNumber(value)).toBeNull();
  });
  it("remove só controles XML inválidos e mantém caracteres numéricos válidos", () => {
    expect(sanitizeOriginalPrintXml("<PRINT>\u0000&#x0;&#1;&#xE7;&#231;&#10;</PRINT>"))
      .toBe("<PRINT>&#xE7;&#231;&#10;</PRINT>");
    expect(() => sanitizeOriginalPrintXml('<!DOCTYPE PRINT SYSTEM "https://invalid.example"><PRINT/>')).toThrow();
  });
  it("reutiliza cotas originais contidas sem converter profundidade em largura", () => {
    const r = run([panel("caixa", -201.7251, 4327.337, 0, 1447.0001, 703, 2710)]);
    r.floor = 0;
    const projection = ([x, , z]: [number, number, number]) => [x * 0.1, -z * 0.1];
    const before = structuredClone(originals);
    const dimensions = originalDimensionsForElevation(r, originals, projection);
    // The 728 witnesses also touch the exact rear face (Y=5030.337).
    expect(originals[7]!.start3d[1]).toBe(5030.337);
    expect(originals[7]!.end3d[1]).toBe(5030.337);
    expect(dimensions.map(({ label }) => label)).toEqual(["1447", "1018", "100", "728"]);
    expect(originals).toEqual(before);
    expect(dimensions.every(({ description }) => description?.startsWith("Cota original"))).toBe(true);
  });
  it("omite cotas de outros conjuntos e discrepâncias de texto, sem corrigir o original", () => {
    const r = run([panel("outro", 0, 0, 0)]);
    const project = printProjector(generatedPrintLayout(r, "front").view);
    expect(originalDimensionsForElevation(r, originals, project)).toEqual([]);
    const r2 = run([panel("caixa", -202, 4327, 0, 1448, 704, 2710)]);
    const changed = { ...originals[0]!, declared: 1400 };
    expect(originalDimensionsForElevation(r2, [changed], project)).toEqual([]);
    expect(changed.drawing.label).toBe("1447");
  });
  it("separa frentes não paralelas mesmo a 0,5 grau para não distorcer cotas", () => {
    const a = module(panel("A", 0, 0, 0)), b = module(panel("B", 600, 0, 0));
    const angle = 0.5 * Math.PI / 180;
    const runs = buildAssemblyRuns([a, b], new Map([
      ["A", { front: [0, -1], cabinet: true }],
      ["B", { front: [Math.sin(angle), -Math.cos(angle)], cabinet: true }],
    ]), [], []);
    expect(runs).toHaveLength(2);
    expect(runs[1]!.facing).not.toEqual(runs[0]!.facing);
  });
  it("separa paredes diferentes mesmo quando as frentes são paralelas", () => {
    const a = module(panel("A", 0, 0, 0)), b = module(panel("B", 600, 0, 0));
    const orientations = new Map([
      ["A", { front: [0, -1] as [number, number], cabinet: true, wallId: "parede1" }],
      ["B", { front: [0, -1] as [number, number], cabinet: true, wallId: "parede2" }],
    ]);
    expect(buildAssemblyRuns([a, b], orientations, [], [])).toHaveLength(2);
    orientations.get("B")!.wallId = "parede1";
    expect(buildAssemblyRuns([a, b], orientations, [], [])).toHaveLength(1);
  });
  it("corta espessuras reais e recuo do fundo, preservando coordenadas", () => {
    const parts = [panel("base", 0, 0, 150, 600, 548, 18.5), panel("fundo", 0, 530, 168.5, 600, 6, 700)];
    const before = structuredClone(parts), r = run(parts);
    const section = installationSection(r);
    expect(section.sections.map(({ thickness }) => thickness)).toEqual([18.5, 6]);
    expect(section.sections.map(({ contours }) => contours.length)).toEqual([1, 1]);
    expect(section.sections[0]!.contours[0]!.map(([, z]) => z).sort()).toEqual([150, 150, 168.5, 168.5]);
    expect(section.sections[1]!.contours[0]!.map(([d]) => d).sort()).toEqual([-530, -530, -536, -536].sort());
    expect(section.depthSpan).toEqual([-548, 0]);
    // The back panel occupies the interval: never declare that solid as an empty gap.
    expect(section.clearHeights).toEqual([]);
    expect(parts).toEqual(before);
  });
  it("mantém o corte idêntico após rotação do conjunto", () => {
    const p = panel("base", 0, 0, 150, 600, 548, 18.5);
    const original = installationSection(run([p]));
    const angle = 37 * Math.PI / 180, c = Math.cos(angle), s = Math.sin(angle);
    const rotated = { ...p, vertices: p.vertices.map(([x, y, z]): [number, number, number] => [c * x - s * y, s * x + c * y, z]) };
    const section = installationSection(run([rotated], [s, -c]));
    expect(section.station).toBeCloseTo(original.station, 8);
    section.lines.forEach((line, i) => line.forEach((point, j) => point.forEach((value, k) =>
      expect(value).toBeCloseTo(original.lines[i]![j]![k]!, 8))));
  });
  it("não fecha bordas ausentes nem preenche uma peça aproximada", () => {
    expect(sectionContours([[[0, 0], [10, 0]], [[10, 0], [10, 10]], [[10, 10], [0, 10]]])).toEqual([]);
    const p = panel("incerta", 0, 0, 0); p.shapeIssue = "Contorno não comprovado";
    const result = installationSection(run([p]));
    expect(result.sections).toEqual([]);
    expect(result.omitted).toEqual(["incerta"]);
  });
  it("cota todos os vãos livres entre prateleiras na elevação interna", () => {
    const r = run([
      panel("lateral esquerda", 0, 0, 0, 18, 570, 1000),
      panel("lateral direita", 582, 0, 0, 18, 570, 1000),
      ...[0, 300, 600, 982].map((z) => panel(`horizontal${z}`, 18, 0, z, 564, 570, 18)),
    ]);
    const layout = generatedPrintLayout(r, "front", false, "interior");
    expect(layout.dimensions.filter(({ description }) => description === "Altura do vão").map(({ label }) => label))
      .toEqual(["282", "282", "364"]);
  });
  it("mede vãos no corte só nos intervalos sem material interceptado", () => {
    const r = run([panel("base", 0, 0, 150, 600, 548, 18.5), panel("prateleira", 0, 0, 450, 600, 548, 18.5)]);
    expect(installationSection(r).clearHeights).toEqual([[168.5, 450]]);
  });
  it("não associa cotas a vazios apenas porque cabem na caixa envolvente", () => {
    const outer: [number, number, number][] = [[0, 0, 0], [100, 0, 0], [100, 100, 0], [0, 100, 0]];
    const hole: [number, number, number][] = [[20, 20, 0], [80, 20, 0], [80, 80, 0], [20, 80, 0]];
    expect(pointOnTechnicalFace([50, 50, 0], outer, [hole])).toBe(false);
    expect(pointOnTechnicalFace([20, 50, 0], outer, [hole])).toBe(true);
    expect(pointOnTechnicalFace([10, 10, 0.6], outer)).toBe(false);
    expect(pointOnTechnicalFace([10, 10, 0.4], outer)).toBe(true);
  });
});