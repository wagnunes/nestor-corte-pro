import { describe, expect, it } from "vitest";
import { DEFAULT_DISABLED_EXECUTIVE_RULES, buildExecutiveLayout, executiveDimensionLabelBounds, executiveDimensionPlacement, executiveDrawingBounds, stackExecutiveDimensions } from "./cotagem";
import { executiveEnvironment, executivePages, executiveRuns, type ExecutiveDimension } from "./model";
import { assemblyBounds, type AssemblyRun } from "../cnc/technical-assembly";
import { printProjector } from "../cnc/promob-print-geometry";
import { floorWitness } from "./dimension-evidence";
import { buildExecutiveBook, numberedExecutivePages } from "./executive-book";
import type { TechnicalModule } from "../cnc/technical-detailing";
import type { Promob3DPart } from "../cnc/promob-3d";

const panel = (id: string, x: number, z: number, width = 600, height = 740): Promob3DPart => ({
  id, moduleId: id, module: id, name: id, description: "", size: [width, 570, height],
  vertices: [x, x + width].flatMap((a) => [0, 570].flatMap((b) => [z, z + height].map((c): [number, number, number] => [a, b, c]))),
  dimensions: { WIDTH: String(width), HEIGHT: String(height), DEPTH: "570" }, kind: "painel", color: [200, 200, 200], edgeColor: [200, 200, 200], material: "MDF", edgeMaterial: "MDF", materialName: "MDF",
});
function run(parts = [panel("lower", 0, 150), panel("upper", 0, 1592, 710, 1018)]): AssemblyRun {
  return { name: "Conjunto", facing: [0, -1], parts, bounds: assemblyBounds(parts, [0, -1]),
    cabinetBounds: parts.map((p) => assemblyBounds([p], [0, -1])), modules: [], labels: [], floor: 0,
    walls: [{ ...panel("wall", -100, 0, 2000, 2710), kind: "parede", prism: { outline: [[-100, 590], [1900, 590], [1900, 610], [-100, 610]], z0: 0, z1: 2710 } }],
  };
}
function moduleWithPanels(id: string, parts: Promob3DPart[]): TechnicalModule {
  return { id, code: id, label: id, origin: [0, 0, 0], features: [], panels: parts.map((part) => ({
    part, reference: part.id, dimensions: part.size, min: part.vertices[0]!,
  })) };
}
describe("pranchas executivas locais", () => {
  it("abre o conjunto com a síntese e referencia as vistas originais do documento", () => {
    const pages = buildExecutiveBook([run()], [], DEFAULT_DISABLED_EXECUTIVE_RULES);
    const summary = pages[0];
    expect(summary?.type).toBe("summary");
    if (summary?.type !== "summary") throw new Error("Prancha de montagem ausente");
    expect(summary.views).toHaveLength(3);
    expect(summary.views[0].view).toEqual(summary.views[1].view);
    expect(summary.links.every(({ target }) => pages.some(({ id }) => id === target))).toBe(true);
  });
  it("gera 4 vistas com aéreos e balcão e 3 sem aéreos, em sequência", () => {
    expect(executivePages([run()]).map((p) => p.kind)).toEqual(["upper", "lower", "facade", "interior"]);
    expect(executivePages([run([panel("lower", 0, 150)])]).map((p) => p.kind)).toEqual(["lower", "facade", "interior"]);
  });
  it("não inventa referência de piso para plantas", () => {
    const r = run(); delete r.floor;
    expect(executivePages([r]).map((p) => p.kind)).toEqual(["facade", "interior"]);
  });
  it("enquadra o móvel, as testemunhas e os textos dentro da prancha, mesmo sem parede", () => {
    const r = run(Array.from({ length: 9 }, (_, i) => panel(String(i), i * 550, i * 180, 550, 900)));
    delete r.walls;
    delete r.floor;
    for (const { kind, run } of executivePages([r])) {
      const layout = buildExecutiveLayout(run, kind);
      const bounds = executiveDrawingBounds(run.parts.flatMap((part) => part.vertices.map(printProjector(layout.view))), layout.dimensions);
      expect(layout.fitsPaper).toBe(true);
      expect(bounds.left).toBeGreaterThanOrEqual(1.99);
      expect(bounds.top).toBeGreaterThanOrEqual(1.99);
      expect(bounds.right).toBeLessThanOrEqual(275.01);
      expect(bounds.bottom).toBeLessThanOrEqual(137.01);
      expect(layout.dimensions.find((d) => d.rule === "largura_total_topo")?.valueMm).toBe(4950);
      expect(layout.dimensions.some((d) => d.rule === "altura_total_parede" || d.rule === "piso_ate_modulo_alto")).toBe(false);
    }
  });
  it("preserva 710, 1018, 1592 e 2710 mm da geometria e permite desligar a regra", () => {
    const r = run(), snapshot = structuredClone(r);
    const layout = buildExecutiveLayout(r, "interior");
    expect(layout.dimensions.map((d) => d.valueMm)).toEqual(expect.arrayContaining([710, 1018, 1592, 2710]));
    expect(buildExecutiveLayout(r, "interior", ["altura_total_parede"]).dimensions.some((d) => d.rule === "altura_total_parede")).toBe(false);
    expect(r).toEqual(snapshot);
  });
  it("câmeras frontal e interna ficam idênticas e cotas são mm na escala física", () => {
    const r = run();
    const front = buildExecutiveLayout(r, "facade"), interior = buildExecutiveLayout(r, "interior");
    expect(front.view).toEqual(interior.view);
    const dimension = front.dimensions.find((d) => d.rule === "largura_total_topo")!;
    expect(Math.abs(dimension.end[0] - dimension.start[0]) * front.denominator).toBeCloseTo(710, 8);
  });
  it("omite apenas as medidas que dependem da peça com geometria não comprovada", () => {
    const r = run(); r.parts[0]!.technicalMeasurementIssue = "Contorno não comprovado";
    const { dimensions, pending } = buildExecutiveLayout(r, "interior");
    expect(pending).toMatchObject([{ id: "lower", issue: "Contorno não comprovado" }]);
    expect(dimensions.map(({ valueMm }) => valueMm)).toEqual(expect.arrayContaining([710, 1018]));
    expect(dimensions.every(({ evidence }) => evidence?.witnesses.every(({ id }) => id !== "lower"))).toBe(true);
    expect(executivePages([r])).toHaveLength(4);
  });
  it("une somente conjuntos comprovadamente na mesma parede e alinhamento", () => {
    const a = run([panel("A", 0, 150)]), b = run([panel("B", 600, 150)]);
    const snapshot = structuredClone([a, b]);
    expect(executiveRuns([a, b])).toHaveLength(1);
    b.facing = [1, 0]; expect(executiveRuns([a, b])).toHaveLength(2);
    b.facing = [0, -1]; b.walls![0]!.id = "other"; expect(executiveRuns([a, b])).toHaveLength(2);
    expect(a).toEqual(snapshot[0]);
  });
  it("empilha intervalos sobrepostos sem descartar cotas nem alterar entradas", () => {
    const dimension = (a: number, b: number): ExecutiveDimension => ({ start: [a, 30], end: [b, 30], label: String(b - a),
      rule: "cadeia_larguras", origin: "geometry", valueMm: b - a, angle: -90, offset: 22 * 25.4 / 72, textAngle: null, tick: .7, extensions: true });
    const list = [dimension(0, 100), dimension(0, 40), dimension(40, 100)];
    const snapshot = structuredClone(list), stacked = stackExecutiveDimensions(list);
    expect(stacked).toHaveLength(3); expect(stacked[0]!.offset).toBeGreaterThan(stacked[1]!.offset);
    expect(stacked[1]!.offset).toBe(stacked[2]!.offset); expect(list).toEqual(snapshot);
  });
  it("separa os textos das cotas curtas e posiciona a largura total na faixa externa", () => {
    const a: ExecutiveDimension = { start: [30, 40], end: [32, 40], label: "18", rule: "espessura_tamponamento",
      origin: "geometry", valueMm: 18, angle: -90, offset: 6, textAngle: null, tick: .7, extensions: true };
    const b: ExecutiveDimension = { ...a, start: [32, 39], end: [34, 39] };
    const total: ExecutiveDimension = { ...a, start: [30, 42], end: [90, 42], label: "600", valueMm: 600, rule: "largura_total_topo" };
    const [first, second, overall] = stackExecutiveDimensions([a, b, total]);
    const y = (d: ExecutiveDimension) => executiveDimensionPlacement(d).start[1];
    expect(y(first!)).not.toBe(y(second!));
    expect(y(overall!)).toBeLessThan(Math.min(y(first!), y(second!)));
    const firstLabel = executiveDimensionLabelBounds(first!), secondLabel = executiveDimensionLabelBounds(second!);
    expect(firstLabel.top >= secondLabel.bottom || secondLabel.top >= firstLabel.bottom).toBe(true);
    expect([first!.valueMm, second!.valueMm, overall!.valueMm]).toEqual([18, 18, 600]);
  });

  it("cota a largura de cada módulo e uma única profundidade quando o balcão é uniforme", () => {
    const r = run([panel("a", 0, 150), panel("b", 600, 150)]);
    const page = executivePages([r]).find((page) => page.kind === "lower")!;
    const layout = buildExecutiveLayout(page.run, page.kind);
    expect(layout.dimensions.map(({ valueMm }) => valueMm).sort((a, b) => a - b)).toEqual([570, 600, 600, 1200]);
    expect(layout.dimensions.some(({ rule }) => rule === "faces_parede")).toBe(false);
    expect(buildExecutiveLayout(page.run, page.kind, []).dimensions.some(({ rule }) => rule === "faces_parede")).toBe(true);
  });
  it("cota a espessura entre as faces físicas na planta e na fachada", () => {
    const a = panel("lat_esq_18mm", 0, 100, 18.4, 700);
    const b = panel("lat_dir", 582.5, 100, 17.5, 700);
    const r = run([a, b]);
    r.cabinetBounds = [r.bounds];
    for (const kind of ["lower", "facade"] as const) {
      const layout = buildExecutiveLayout(r, kind);
      const sides = layout.dimensions.filter(({ rule }) => rule === "espessura_tamponamento");
      expect(sides[0]?.valueMm).toBeCloseTo(18.4, 8);
      expect(sides[0]?.evidence?.nominalMm).toBe(18);
      expect(sides[1]?.valueMm).toBeCloseTo(17.5, 8);
      for (const side of sides) {
        const [p, q] = side.evidence!.witnesses;
        expect(q.id).toBe(p.id);
        expect(q.point[0] - p.point[0]).toBe(side.valueMm);
        expect(q.point.slice(1)).toEqual(p.point.slice(1));
      }
    }
  });
  it("reproduz uma cadeia vertical a partir dos níveis do projeto, sem valores fixos", () => {
    const r = run([panel("rodape", 0, 0, 600, 100), panel("balcao", 0, 100, 600, 694),
      panel("aereo", 0, 1544, 620, 1018), panel("fechamento", 0, 2562, 620, 692)]);
    const layout = buildExecutiveLayout(r, "facade");
    const heights = layout.dimensions.filter(({ rule }) => rule === "cadeia_alturas");
    expect(heights.map(({ valueMm }) => valueMm)).toEqual([100, 694, 750, 1018, 692]);
    heights.forEach(({ evidence, valueMm }) =>
      expect(evidence!.witnesses[1].point[2] - evidence!.witnesses[0].point[2]).toBe(valueMm));
  });
  it("mantém a largura total e a profundidade físicas, separadas das larguras declaradas no XML", () => {
    const r = run([panel("base", 0, 100, 600, 700)]);
    const declaration = panel("base", 0, 100, 610, 700);
    const layout = buildExecutiveLayout({ ...r, executiveEntities: [{
      id: "base", sourceId: "pla_base", moduleId: "base", groupId: null, wallId: null,
      kind: "module", name: "Base", vertices: declaration.vertices,
    }] }, "lower");
    expect(layout.dimensions.find(({ rule }) => rule === "largura_total_topo")).toMatchObject({ origin: "geometry", valueMm: 600 });
    expect(layout.dimensions.find(({ rule }) => rule === "cadeia_larguras")).toMatchObject({ origin: "declared", valueMm: 610 });
    expect(layout.dimensions.find(({ rule }) => rule === "profundidade_pontas")).toMatchObject({ origin: "geometry", valueMm: 570 });
  });
  it("mantém torres no nível do seu módulo e preserva os aéreos em planta", () => {
    const tower = panel("torre", 0, 100, 500, 2200);
    const aerial = panel("aereo", 500, 1500, 570, 700);
    const r = run([tower, aerial]);
    r.modules = [moduleWithPanels("torre", [tower]), moduleWithPanels("aereo", [aerial])];
    const pages = executivePages([r]);
    expect(pages.find((page) => page.kind === "upper")?.run.parts.map(({ id }) => id)).toEqual(["aereo"]);
    expect(pages.find((page) => page.kind === "lower")?.run.parts.map(({ id }) => id)).toEqual(["torre"]);
  });
  it("encaminha todas as cotas que excedem a vista para detalhes e liga cortes à planta", () => {
    const parts = Array.from({ length: 6 }, (_, i) => {
      const id = `mod-${i}`, x = i * 600;
      const components = [panel(`${id}-a`, x, 100, 18, 700), panel(`${id}-b`, x + 582, 100, 18, 700),
        ...[100, 250, 390, 510, 640, 782].map((z) => panel(`${id}-${z}`, x + 18, z, 564, 18))];
      for (const part of components) part.moduleId = id;
      return components;
    });
    const r = run(parts.flat());
    r.modules = parts.map((panels) => moduleWithPanels(panels[0]!.moduleId, panels));
    r.cabinetBounds = parts.map((panels) => assemblyBounds(panels, r.facing));
    const pages = buildExecutiveBook([r], [], DEFAULT_DISABLED_EXECUTIVE_RULES);
    const overview = pages.find((p) => p.type === "overview" && p.kind === "interior");
    if (overview?.type !== "overview") throw new Error("Elevação interna ausente");
    const deferred = pages.flatMap((p) => (p.type === "detail" || p.type === "thickness") && p.from === overview.id ? p.type === "detail" ? p.dimensions : p.rows.map(({ dimension }) => dimension) : []);
    expect(overview.layout.overflow.length).toBeGreaterThan(0);
    expect(deferred).toEqual(expect.arrayContaining(overview.layout.overflow));
    const plan = pages.find((p) => p.type === "overview" && p.kind === "lower");
    const cut = pages.find((p) => p.type === "section");
    if (plan?.type !== "overview" || cut?.type !== "section") throw new Error("Corte ou planta ausente");
    expect(plan.section?.station).toBe(cut.section.station);
    expect(plan.links.some(({ target }) => target === cut.id)).toBe(true);
    const numbered = numberedExecutivePages(pages);
    expect(numbered.map(({ number }) => number)).toEqual(pages.map((_, i) => i + 1));
    expect(numbered.every(({ total }) => total === pages.length)).toBe(true);
  });
  it("reutiliza o corte quando as duas plantas interceptam as mesmas peças e contornos", () => {
    const r = run();
    const pages = buildExecutiveBook([r], [], DEFAULT_DISABLED_EXECUTIVE_RULES);
    const cuts = pages.filter((p) => p.type === "section");
    expect(cuts).toHaveLength(1);
    expect(cuts[0]!.title).toBe("Corte A–A / B–B");
    expect(cuts[0]!.stations).toEqual([{ label: "A", value: 355 }, { label: "B", value: 300 }]);
    for (const kind of ["upper", "lower"] as const) {
      const plan = pages.find((p) => p.type === "overview" && p.kind === kind);
      expect(plan?.links[0]?.target).toBe(cuts[0]!.id);
    }
    expect(cuts[0]!.links).toHaveLength(2);
  });
  it("mantém cortes separados quando as estações interceptam peças diferentes", () => {
    const r = run([panel("lower", 0, 100), panel("upper", 620, 1500)]);
    const pages = buildExecutiveBook([r], [], DEFAULT_DISABLED_EXECUTIVE_RULES);
    expect(pages.filter((p) => p.type === "section").map(({ title }) => title)).toEqual(["Corte A–A", "Corte B–B"]);
  });
  it("reúne em quadro as espessuras que não cabem na elevação, com acesso às peças", () => {
    const sides = Array.from({ length: 18 }, (_, i) => panel(`lateral-${i}`, i * 60, 100, 18, 700));
    const r = run(sides);
    r.modules = sides.map((side) => moduleWithPanels(side.id, [side]));
    const pages = buildExecutiveBook([r], [], DEFAULT_DISABLED_EXECUTIVE_RULES);
    const interior = pages.find((p) => p.type === "overview" && p.kind === "interior");
    if (interior?.type !== "overview") throw new Error("Elevação interna ausente");
    const rows = pages.flatMap((p) => p.type === "thickness" && p.from === interior.id ? p.rows : []);
    expect(rows.length).toBeGreaterThan(1);
    expect(rows.map(({ dimension }) => dimension)).toEqual(interior.layout.overflow);
    expect(rows.every(({ module, dimension }) => module === dimension.evidence?.witnesses[0].id)).toBe(true);
    expect(pages.some((p) => p.type === "detail" && p.from === interior.id)).toBe(false);
  });
  it("apoia a cota no piso importado próximo ao móvel", () => {
    const r = run();
    r.floorOutlines = [[[0, 0], [2000, 0], [2000, 3000], [0, 3000]]];
    expect(floorWitness(r, [700, -600, 900])?.point).toEqual([700, 600, 0]);
    expect(floorWitness(r, [700, 200, 900])?.point).toEqual([700, 0, 0]);
  });
  it("mantém sinalizada a largura total desativada pelo operador", () => {
    const r = run();
    const book = buildExecutiveBook([r], [], ["largura_total_topo"]);
    const facade = book.find((p) => p.type === "overview" && p.kind === "facade");
    expect(facade).toMatchObject({ widthDisabled: true });
    if (facade?.type !== "overview") throw new Error("Elevação frontal ausente");
    expect(facade.layout.dimensions.some(({ rule }) => rule === "largura_total_topo")).toBe(false);
    expect(facade.layout.dimensions.find(({ rule }) => rule === "altura_total_conjunto")?.valueMm).toBe(2610);
  });
  it("vincula chamadas 3D às portas identificadas no arquivo", () => {
    const passante = { ...panel("p1", 10, 100), description: "Porta passante" };
    const groove = { ...panel("p2", 630, 100), description: "Porta com ranhuras" };
    const other = { ...panel("p3", 1250, 100), description: "Porta lisa" };
    const book = buildExecutiveBook([run([passante, groove, other])], [], DEFAULT_DISABLED_EXECUTIVE_RULES);
    const iso = book.find((page) => page.type === "iso");
    expect(iso).toMatchObject({ notes: [{ partId: "p1", title: "Porta passante" }, { partId: "p2", title: "Porta com ranhuras" }] });
  });
  it("ambiente usa a primeira palavra do arquivo", () => {
    expect(executiveEnvironment("WC_SOCIAL_PEREQUE.promob")).toBe("WC");
    expect(executiveEnvironment("LAVANDERIA_PEREQUE.promob")).toBe("LAVANDERIA");
  });
});
