import { describe, expect, it } from "vitest";
import { doorSector, furnitureInDoorSwing } from "./door-swing";
import { changeOpening, parseWalls, type FurnitureReference, type Wall, type WallOpening } from "./parametric-walls";

const wall: Wall = {
  id: "wall", a: { x: 0, y: 0 }, b: { x: 4000, y: 0 }, height: 2700, thickness: 150, elevation: 0, reference: "left",
};
const door: WallOpening = { id: "door", kind: "door", width: 800, height: 2100, offset: 500, sill: 0,
  swing: { hinge: "start", side: "left" } };
const volume = (id: string, min: FurnitureReference["min"], max: FurnitureReference["max"]): FurnitureReference =>
  ({ id, name: id, min, max });

describe("giro de porta na planta", () => {
  it("calcula dobradiça, folha aberta e raio na face escolhida", () => {
    expect(doorSector(wall, door)).toMatchObject({
      hinge: { x: 500, y: 0 }, closed: { x: 1300, y: 0 }, open: { x: 500, y: 800 }, radius: 800,
    });
    expect(doorSector(wall, { ...door, swing: { hinge: "end", side: "right" } })).toMatchObject({
      hinge: { x: 1300, y: -150 }, closed: { x: 500, y: -150 }, open: { x: 1300, y: -950 },
    });
  });

  it("detecta volumes no setor circular e na altura da folha", () => {
    const sector = doorSector(wall, door)!;
    const hit = volume("interfere", [700, 200, 100], [850, 450, 1000]);
    const corner = volume("fora do arco", [1150, 650, 0], [1250, 750, 1900]);
    const sameHeight = volume("acima da folha", [700, 200, 2100], [850, 450, 2400]);
    const behind = volume("lado oposto", [600, -210, 0], [850, -10, 1500]);
    const enclosing = volume("envolve dobradiça", [0, -300, 0], [2000, 1200, 1000]);
    expect(furnitureInDoorSwing(sector, [hit, corner, sameHeight, behind, enclosing])).toEqual([hit, enclosing]);
  });

  it("usa o sistema local de uma parede vertical e sua elevação", () => {
    const vertical = { ...wall, a: { x: 300, y: 100 }, b: { x: 300, y: 4100 }, elevation: 200 };
    const sector = doorSector(vertical, door)!;
    expect(sector).toMatchObject({ hinge: { x: 300, y: 600 }, open: { x: -500, y: 600 }, bottom: 200, top: 2300 });
    const hit = volume("lateral", [-150, 800, 300], [-50, 920, 1000]);
    const below = volume("abaixo", [-150, 800, 0], [-50, 920, 180]);
    expect(furnitureInDoorSwing(sector, [hit, below])).toEqual([hit]);
  });

  it("persiste o giro e mantém arquivos anteriores com apenas o vão", () => {
    const withSwing = changeOpening(wall, door);
    expect(parseWalls(JSON.stringify({ version: 1, walls: [withSwing] }))).toEqual([withSwing]);
    const { swing, ...oldDoor } = door;
    expect(doorSector(wall, oldDoor)).toBeNull();
    expect(() => changeOpening(wall, { ...door, kind: "window" })).toThrow();
  });
});
