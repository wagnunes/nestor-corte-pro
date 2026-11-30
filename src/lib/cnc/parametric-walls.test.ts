import { describe,it,expect } from "vitest";
import { distance,endpoint,footprint,insertWall,editWall,parseWalls,snapPoint,type Wall } from "./parametric-walls";
const wall:Wall={id:"a",a:{x:0,y:0},b:{x:4000,y:0},height:2700,thickness:150,elevation:0,reference:"left"};
describe("parametric walls",()=>{
  it("preserves the internal reference face",()=>{expect(footprint(wall)).toEqual([{x:0,y:-150},{x:4000,y:-150},{x:4000,y:0},{x:0,y:0}]);});
  it("builds exact orthogonal lengths",()=>{expect(endpoint(wall.b,3000,90)).toEqual({x:4000,y:3000});expect(distance(wall.a,wall.b)).toBe(4000);});
  it("updates connected endpoints",()=>{const b={...wall,id:"b",a:wall.b,b:{x:4000,y:3000}};expect(editWall([wall,b],{...wall,b:{x:4500,y:0}})[1].a).toEqual({x:4500,y:0});});
  it("rejects duplicates and zero lengths",()=>{expect(()=>insertWall([wall],{...wall,id:"b",a:wall.b,b:wall.a})).toThrow();expect(()=>insertWall([],{...wall,b:wall.a})).toThrow();});
  it("snaps to wall segments",()=>{expect(snapPoint({x:2000,y:5},[wall],10,100)).toEqual({x:2000,y:0});});
  it("roundtrips a versioned file",()=>{expect(parseWalls(JSON.stringify({version:1,walls:[wall]}))).toEqual([wall]);expect(()=>parseWalls('{"version":2,"walls":[]}')).toThrow();});
});
