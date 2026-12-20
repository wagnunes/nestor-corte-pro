import { describe, expect, it } from "vitest";
import { buildExecutiveLayout, stackExecutiveDimensions } from "./cotagem";
import { executiveEnvironment, executivePages, executiveRuns, parseGroovedDoors, type ExecutiveDimension } from "./model";
import { assemblyBounds, type AssemblyRun } from "../cnc/technical-assembly";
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
describe("pranchas executivas locais", () => {
  it("gera 4 vistas com aéreos e balcão e 3 sem aéreos, em sequência", () => {
    expect(executivePages([run()]).map((p) => p.kind)).toEqual(["upper", "lower", "facade", "interior"]);
    expect(executivePages([run([panel("lower", 0, 150)])]).map((p) => p.kind)).toEqual(["lower", "facade", "interior"]);
  });
  it("não inventa referência de piso para plantas", () => {
    const r = run(); delete r.floor;
    expect(executivePages([r]).map((p) => p.kind)).toEqual(["facade", "interior"]);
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
  it("omite cotas de geometria não comprovada, sem esconder a vista", () => {
    const r = run(); r.parts[0]!.technicalMeasurementIssue = "Contorno não comprovado";
    expect(buildExecutiveLayout(r, "interior").dimensions).toEqual([]);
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
  it("ambiente usa a primeira palavra do arquivo e ranhuras exigem números positivos", () => {
    expect(executiveEnvironment("WC_SOCIAL_PEREQUE.promob")).toBe("WC");
    expect(executiveEnvironment("LAVANDERIA_PEREQUE.promob")).toBe("LAVANDERIA");
    expect(parseGroovedDoors("1,2,1")).toEqual([1, 2]); expect(parseGroovedDoors("")).toEqual([]);
    expect(() => parseGroovedDoors("0,2")).toThrow(); expect(() => parseGroovedDoors("1,x")).toThrow();
  });
});
