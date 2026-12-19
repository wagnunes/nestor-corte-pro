import { findTechnicalFloor } from "./technical-room-context";
import { describe, expect, it } from "vitest";
import { generatedPrintLayout, printDimensionPlacement, printDimensionSegments, printProjector } from "./promob-print-geometry";
import { buildAssemblyRuns, type ModuleOrientation } from "./technical-assembly";
import { scopeTechnicalPromobModule, technicalEnvironment, type PrintView, type TechnicalPromobSource } from "./promob-print";
import { installationPlan, installationSection, nearbyInstallationPoints, type InstallationPoint } from "./technical-installation";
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
  return { id, label: id, code: id, panels: [{ part, reference: "P1", dimensions: [740, 600, 570], min: [x, y, z] }], features: [], origin: [x, y, z] };
}

describe("geração de pranchas a partir da cena Promob", () => {
  it("enquadra somente o módulo do visualizador sem mudar o conjunto original", () => {
    const modules = [cabinet("A", 0, 0, 150), cabinet("B", 600, 0, 150)];
    const orientations = new Map<string, ModuleOrientation>([
      ["A", { front: [0, -1], cabinet: true }],
      ["B", { front: [0, -1], cabinet: true }],
    ]);
    const runs = buildAssemblyRuns(modules, orientations, [], []);
    const parts = runs.flatMap((run) => run.parts);
    const source: TechnicalPromobSource = {
      book: { name: "Projeto", fileName: "Projeto.promob", modules, panels: modules.flatMap((m) => m.panels), pages: [] },
      scene: { name: "Projeto", parts, entityCount: parts.length, materialNames: {}, unknownMaterials: [] },
      runs, clientFields: undefined, warning: "", orientations, originalPrints: [],
      floorOutlines: new Map([[0, [[[-100, -100], [1300, -100], [1300, 600], [-100, 600]]]]]),
    };
    const scoped = scopeTechnicalPromobModule(source, "B");
    expect(scoped?.modules).toEqual([modules[1]]);
    expect(scoped?.parts).toEqual([parts[1]]);
    expect(scoped?.floor).toBe(0);
    expect(scoped?.bounds.right! - scoped?.bounds.left!).toBe(600);
    expect(runs[0]?.modules).toHaveLength(2);
    expect(scopeTechnicalPromobModule(source, "inexistente")).toBeUndefined();
  });

  it("reserva margens A4 e preserva a escala física entre as duas elevações cotadas", () => {
    const module = cabinet("A", 0, 0, 150);
    const part = module.panels[0]!.part;
    part.vertices = part.vertices.map(([x, y, z]) => [x * 5750.398 / 600, y, 150 + (z - 150) * 2289 / 740]);
    const [run] = buildAssemblyRuns([module], new Map([["A", { front: [0, -1], cabinet: true }]]), [], [0]);
    const facade = generatedPrintLayout(run!, "front", false, "facade");
    const interior = generatedPrintLayout(run!, "front", false, "interior");
    expect(facade.denominator).toBe(25);
    expect(interior.view.camera).toEqual(facade.view.camera);
    const [width, height] = facade.dimensions;
    expect(width?.label).toBe("5750,398");
    expect(height?.label).toBe("2439");
    expect(Math.abs(width!.end[0] - width!.start[0])).toBeCloseTo(5750.398 / 25, 8);
    expect(printDimensionPlacement(width!).middle[1]).toBeGreaterThan(6.1);
    expect(printDimensionPlacement(height!).middle[0]).toBeLessThan(facade.view.box.width - 5);
  });

  it("preserva frações de milímetro e omite cotas quando a geometria não é verificável", () => {
    const module = cabinet("precisão", 12000, 0, 0);
    const part = module.panels[0]!.part;
    part.vertices = part.vertices.map(([x, y, z]) => [x === 12600 ? x + 0.0007 : x, y, z]);
    const [run] = buildAssemblyRuns([module], new Map(), [], []);
    expect(generatedPrintLayout(run!, "front").dimensions[0]?.label).toBe("600,0007");
    part.technicalMeasurementIssue = "Contorno curvo";
    expect(generatedPrintLayout(run!, "front").dimensions).toEqual([]);
    expect(generatedPrintLayout(run!, "detail").verified).toBe(false);
  });

  it("usa a altura de um piso somente quando sua projeção cobre o conjunto", () => {
    const [run] = buildAssemblyRuns([cabinet("A", 0, 0, 150)], new Map(), [], []);
    const rect = (left: number): [number, number][][] => [
      [[left, -50], [left + 800, -50], [left + 800, 680], [left, 680]],
    ];
    expect(findTechnicalFloor(run!, new Map([[0, rect(-50)], [120, rect(3000)]]))).toBe(0);
    expect(findTechnicalFloor(run!, new Map([[120, rect(3000)]]))).toBeUndefined();
  });

  it("oculta a parede que intercepta a vista e mantém a parede de referência", () => {
    const module = cabinet("A", 0, 0, 0);
    const [run] = buildAssemblyRuns([module], new Map([["A", { front: [0, -1], cabinet: true }]]), [], []);
    const wall = (id: string, y: number): Promob3DPart => ({
      ...module.panels[0]!.part, id, kind: "parede",
      prism: { outline: [[-800, y], [1000, y], [1000, y + 50], [-800, y + 50]], z0: 0, z1: 2500 },
    });
    const foreground = wall("frente", -300), background = wall("fundo", 590);
    run!.walls = [foreground, background];
    expect(generatedPrintLayout(run!, "cover").walls).toEqual([background]);
    expect(generatedPrintLayout(run!, "detail").walls).toEqual([background]);
  });

  it("enquadra o móvel e aproxima a planta mesmo com uma parede extensa", () => {
    const module = cabinet("A", 0, 0, 0);
    const [run] = buildAssemblyRuns([module], new Map([["A", { front: [0, -1], cabinet: true }]]), [], []);
    const wall: Promob3DPart = {
      ...module.panels[0]!.part, id: "parede", kind: "parede",
      prism: { outline: [[-8000, 590], [8000, 590], [8000, 640], [-8000, 640]], z0: 0, z1: 2500 },
    };
    run!.walls = [wall];
    const cover = generatedPrintLayout(run!, "cover");
    expect(cover.walls).toEqual([wall]);
    expect(cover.view.camera.scale).toBe(generatedPrintLayout(run!, "cover", false).view.camera.scale);
    const plan = installationPlan(run!, [], { x: 0, y: 0, width: 150, height: 100 });
    expect(plan.view.camera.scale).toBeGreaterThan(0.07);
  });

  it("mostra a face larga de um painel isolado com uma única cota de altura total", () => {
    const panel = cabinet("painel", 0, 0, 0);
    const part = panel.panels[0]!.part;
    part.vertices = part.vertices.map(([x, y, z]) => [x / 30, y, z]);
    const [run] = buildAssemblyRuns([panel], new Map([["painel", { front: [0, -1], cabinet: false }]]), [], [0]);
    expect(run!.bounds.right - run!.bounds.left).toBe(570);
    expect(generatedPrintLayout(run!, "front").dimensions.map(({ label }) => label)).toEqual(["570", "740"]);
    expect(generatedPrintLayout(run!, "detail").dimensions.map(({ label }) => label)).toContain("20");
  });

  it("deduplica pontos de instalação coincidentes e corta as faces na posição indicada", () => {
    const [run] = buildAssemblyRuns([cabinet("A", 0, 0, 150)], new Map(), [], [0]);
    const water: InstallationPoint = { name: "Água fria", position: [200, 570, 450] };
    const higher: InstallationPoint = { ...water, position: [200, 570, 550] };
    const outlet: InstallationPoint = { ...water, name: "Tomada" };
    expect(nearbyInstallationPoints(run!, [
      water, { ...water }, higher, outlet, { ...water, position: [1600, 570, 450] },
    ])).toEqual([water, higher, outlet]);

    const { station, lines } = installationSection(run!);
    expect(station).toBe(300);
    expect(lines).toHaveLength(4);
    expect(lines.flat()).toEqual(expect.arrayContaining([[-570, 150], [0, 150], [-570, 890], [0, 890]]));
  });

  it("mede até a face mais próxima da parede e evita cotar a espessura da parede como folga", () => {
    const [run] = buildAssemblyRuns([cabinet("A", 0, 0, 150)], new Map(), [], [0]);
    const wall = cabinet("parede", -200, 600, 0).panels[0]!.part;
    wall.prism = { outline: [[-200, 600], [800, 600], [800, 750], [-200, 750]], z0: 0, z1: 2700 };
    run!.walls = [wall];
    const box = { x: 0, y: 0, width: 150, height: 100 };
    expect(installationPlan(run!, [], box).offsets[0]?.label).toBe("30");
    wall.prism.outline = [[-200, 569.6], [800, 569.6], [800, 719.6], [-200, 719.6]];
    expect(installationPlan(run!, [], box).offsets).toEqual([]);
  });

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

  it("cota as laterais físicas e o vão entre suas faces sem alterar a largura externa", () => {
    const lower = cabinet("base", 20, 0, 150);
    const upper = cabinet("alto", 20, 0, 1680);
    const [run] = buildAssemblyRuns([lower, upper], new Map(), [], [0]);
    const assembly = run!;
    const lateral = (id: string, x: number, depth: number): Promob3DPart => {
      const part = cabinet(id, 0, 0, 0).panels[0]!.part;
      return { ...part, vertices: part.vertices.map(([a, b, c]) => [x + a / 30, b / 570 * depth, c / 740 * 2710]) };
    };
    assembly.structuralParts = [lateral("esquerda", 0, 700), lateral("direita", 620, 890)];
    assembly.parts.push(...assembly.structuralParts);
    assembly.bounds = { left: 0, right: 640, back: -890, front: 0, bottom: 0, top: 2710 };
    const detail = generatedPrintLayout(assembly, "detail");
    expect(detail.dimensions.filter((item) => item.description === "Profundidade da lateral").map((item) => item.label))
      .toEqual(["700", "890"]);
    const front = generatedPrintLayout(assembly, "front");
    expect(front.dimensions[0]?.label).toBe("640");
    expect(front.dimensions.find((item) => item.description === "Largura do vão entre laterais")?.label).toBe("600");
    expect(front.dimensions.find((item) => item.description === "Altura do vão")?.label).toBe("790");
    const shelf = cabinet("prateleira", 20, 0, 1200).panels[0]!.part;
    shelf.vertices = shelf.vertices.map(([x, y, z]) => [x, y, 1200 + (z - 1200) / 74]);
    assembly.parts.push(shelf);
    expect(generatedPrintLayout(assembly, "front").dimensions.find((item) => item.description === "Altura do vão")?.label).toBe("470");
  });

  it("recorta o piso original na região do móvel e o mantém opcional", () => {
    const [run] = buildAssemblyRuns([cabinet("A", 0, 0, 150)], new Map(), [], [0]);
    const assembly = run!;
    assembly.floorOutlines = [[[-2000, -2000], [2000, -2000], [2000, 2000], [-2000, 2000]]];
    expect(generatedPrintLayout(assembly, "cover").floorPaths).toHaveLength(1);
    expect(generatedPrintLayout(assembly, "front").floorPaths).toEqual([]);
    expect(generatedPrintLayout(assembly, "detail", false).floorPaths).toEqual([]);
  });

  it("mantém a largura embaixo na perspectiva e a profundidade nas laterais superiores", () => {
    const [run] = buildAssemblyRuns([cabinet("A", 0, 0, 150)], new Map(), [], [0]);
    const { dimensions, view } = generatedPrintLayout(run!, "detail");
    const overall = printDimensionPlacement(dimensions.find((item) => item.description === "Largura total")!);
    const depth = printDimensionPlacement(dimensions.find((item) => item.label === "570")!);
    expect(overall.middle[1]).toBeGreaterThan(depth.middle[1] + 20);
    expect(overall.end[1]).toBeLessThan(view.box.y + view.box.height);
  });

  it("abre um intervalo na cota horizontal para deixar a vertical contínua", () => {
    const segments = printDimensionSegments({
      start: [10, 30], end: [30, 30], crossing: 0.3, label: "800", angle: 0, offset: 0,
      textAngle: null, tick: 1.15, extensions: false,
    }, [10, 30], [30, 30]);
    expect(segments).toHaveLength(2);
    expect(segments[0]![0]).toEqual([10, 30]);
    expect(segments[0]![1][0]).toBeLessThan(16);
    expect(segments[1]![0][0]).toBeGreaterThan(16);
    expect(segments[1]![1]).toEqual([30, 30]);
  });

  it("usa o nome de ambiente explícito do Promob e reconhece o prefixo do nome do arquivo quando necessário", () => {
    expect(technicalEnvironment("JHB", "COZINHA22 Rafael e Vanessa.promob")).toBe("COZINHA");
    expect(technicalEnvironment("Closet casal", "COZINHA22 Rafael e Vanessa.promob")).toBe("Closet casal");
    expect(technicalEnvironment("JHB", "Rafael Cozinha.promob")).toBe("JHB");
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
