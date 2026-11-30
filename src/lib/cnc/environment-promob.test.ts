import { describe, expect, it } from "vitest";
import { environmentFromPromob } from "./environment-promob";
import { editWall, footprint } from "./parametric-walls";
import type { Promob3DPart, Promob3DScene } from "./promob-3d";

const part: Promob3DPart = {
  id: "part", name: "Peça", description: "", dimensions: { WIDTH: "", HEIGHT: "", DEPTH: "" },
  size: [100, 100, 100], vertices: [[100, 110, 0], [200, 210, 300]],
  color: [0, 0, 0], edgeColor: [0, 0, 0], material: "", edgeMaterial: "",
  materialName: "", kind: "painel", module: "Armário", moduleId: "m1",
};
const wall = (outline: [number, number][]): Promob3DPart => ({
  ...part, kind: "parede", prism: { outline, z0: 20, z1: 2720 },
});
const scene = (parts: Promob3DPart[]): Promob3DScene => ({
  parts, name: "Ambiente", entityCount: parts.length, materialNames: {}, unknownMaterials: [],
});
const area = (points: [number, number][]) => Math.abs(points.reduce((sum, [x, y], i) => {
  const [nextX, nextY] = points[(i + 1) % points.length]!;
  return sum + x * nextY - y * nextX;
}, 0)) / 2;

describe("cópia de paredes Promob para construção", () => {
  it("conserva o contorno de uma parede chanfrada e a posição dos móveis", () => {
    const outline: [number, number][] = [[100, 0], [4000, 0], [3900, 150], [0, 150], [100, 0]];
    const source = scene([wall(outline), part]);
    const { environment, skipped } = environmentFromPromob(source);
    expect(skipped).toBe(0);
    expect(environment.walls).toHaveLength(1);
    const drawn = environment.walls[0]!;
    expect(drawn).toMatchObject({ height: 2700, elevation: 20, thickness: 150 });
    expect(new Set(footprint(drawn).map(({ x, y }) => `${x}:${y}`))).toEqual(new Set(outline.map(([x, y]) => `${x}:${y}`)));
    expect(environment.furniture).toEqual([{ id: "modulo:m1", name: "Armário", min: [100, 110, 0], max: [200, 210, 300] }]);
    expect(editWall(environment.walls, { ...drawn, height: 2500 })[0]?.height).toBe(2500);
    expect(source.parts[0]?.prism?.z1).toBe(2720);
  });

  it("divide o contorno ortogonal côncavo de uma parede contínua sem ocupar o interior do cômodo", () => {
    // Região superior da parede contínua do lote CLOSET_JOIVILE_CAPELINI, transladada.
    const outline: [number, number][] = [
      [0, 0], [-600, 0], [-600, 2970], [2910, 2970], [2910, 480], [750, 480], [750, -2412.857],
      [900, -2412.857], [900, 330], [3060, 330], [3060, 3120], [-750, 3120], [-750, -150], [0, -150],
    ];
    const result = environmentFromPromob(scene([wall(outline)]));
    expect(result.skipped).toBe(0);
    expect(result.environment.walls.length).toBeGreaterThan(1);
    const sum = result.environment.walls.reduce((total, item) =>
      total + area(footprint(item).map(({ x, y }) => [x, y])), 0);
    expect(sum).toBeCloseTo(area(outline), 2);
  });

  it("indica um perfil sem correspondência paramétrica", () => {
    expect(environmentFromPromob(scene([wall([[0, 0], [100, 90], [400, 0]])]))).toMatchObject({
      skipped: 1, environment: { walls: [] },
    });
  });
});
