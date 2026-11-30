import { describe,it,expect } from "vitest";
import { changeOpening, distance,endpoint,footprint,insertWall,editWall,parseWalls,parseEnvironment,snapPoint,wallSolids,type Wall } from "./parametric-walls";
const wall:Wall={id:"a",a:{x:0,y:0},b:{x:4000,y:0},height:2700,thickness:150,elevation:0,reference:"left"};
describe("parametric walls",()=>{
  it("preserves the internal reference face",()=>{expect(footprint(wall)).toEqual([{x:0,y:-150},{x:4000,y:-150},{x:4000,y:0},{x:0,y:0}]);});
  it("builds exact orthogonal lengths",()=>{expect(endpoint(wall.b,3000,90)).toEqual({x:4000,y:3000});expect(distance(wall.a,wall.b)).toBe(4000);});
  it("updates connected endpoints",()=>{const b={...wall,id:"b",a:wall.b,b:{x:4000,y:3000}};expect(editWall([wall,b],{...wall,b:{x:4500,y:0}})[1]!.a).toEqual({x:4500,y:0});});
  it("rejects duplicates and zero lengths",()=>{expect(()=>insertWall([wall],{...wall,id:"b",a:wall.b,b:wall.a})).toThrow();expect(()=>insertWall([],{...wall,b:wall.a})).toThrow();});
  it("snaps to wall segments",()=>{expect(snapPoint({x:2000,y:5},[wall],10,100)).toEqual({x:2000,y:0});});
  it("roundtrips a versioned file",()=>{expect(parseWalls(JSON.stringify({version:1,walls:[wall]}))).toEqual([wall]);expect(()=>parseWalls('{"version":2,"walls":[]}')).toThrow();});
  it("produz um vão de porta até o piso e um vão de janela acima do peitoril", () => {
    const withDoor = changeOpening(wall, { id: "d", kind: "door", offset: 500, width: 800, height: 2100, sill: 0 });
    const withWindow = changeOpening(withDoor, { id: "j", kind: "window", offset: 1800, width: 1200, height: 1000, sill: 900 });
    const solids = wallSolids(withWindow);
    const range = (x: number) => solids.filter(({ outline }) =>
      Math.min(...outline.map((p) => p.x)) < x && Math.max(...outline.map((p) => p.x)) > x)
      .map(({ elevation, height }) => [elevation, height]);
    expect(range(700)).toEqual([[2100, 600]]);
    expect(range(2000)).toEqual([[0, 900], [1900, 800]]);
    expect(range(3500)).toEqual([[0, 2700]]);
  });

  it("rejeita sobreposição e preserva a edição anterior quando as novas medidas invalidam o vão", () => {
    const opening = { id: "j", kind: "window", offset: 1800, width: 1200, height: 1000, sill: 900 } as const;
    const existing = changeOpening(wall, opening);
    expect(() => changeOpening(existing, { ...opening, id: "outro", offset: 2500 })).toThrow("sobrepõe");
    expect(() => editWall([existing], { ...existing, b: { x: 2600, y: 0 } })).toThrow("vãos");
    expect(existing.openings).toEqual([opening]);
  });

  it("reabre vãos e volumes de referência, inclusive arquivos antigos sem volumes", () => {
    const drawing = { version: 1, walls: [changeOpening(wall, { id: "d", kind: "door", offset: 0, width: 800, height: 2100, sill: 0 })],
      furniture: [{ id: "m", name: "Módulo", min: [5, 10, 0], max: [100, 150, 200] }] };
    expect(parseEnvironment(JSON.stringify(drawing))).toEqual(drawing);
    expect(parseEnvironment(JSON.stringify({ version: 1, walls: [wall] })).furniture).toEqual([]);
    expect(() => parseEnvironment('{"version":1,"walls":[null]}')).toThrow();
  });
});
