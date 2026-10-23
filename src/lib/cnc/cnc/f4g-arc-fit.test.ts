import { describe, it, expect } from "vitest";
import { fitF4gInnerArcs } from "./f4g-arc-fit";
import type { CncPath } from "./types";

describe("reconstrução conservadora de arcos internos F4G", () => {
  it("converte um quadrante circular discretizado para G2/G3", () => {
    const r=100, count=80;
    const points=Array.from({length:count+1},(_,i)=>({x:200+r*Math.cos(i*Math.PI/2/count),y:300+r*Math.sin(i*Math.PI/2/count)}));
    const path:CncPath={start:points[0]!,segs:points.slice(1).map(p=>({kind:"line" as const,...p})),closed:false};
    const result=fitF4gInnerArcs(path);
    expect(result.segs.some(s=>s.kind==="arc")).toBe(true);
    expect(result.segs.length).toBeLessThan(20);
    expect(result.segs[result.segs.length-1]).toMatchObject({x:points[count]!.x,y:points[count]!.y});
  });
  it("remove passos nulos e ajusta curvas curtas com menos de cinco pontos", () => {
    const pts = Array.from({length: 5}, (_,i) => ({x: 100*Math.cos(i*Math.PI/24), y: 100*Math.sin(i*Math.PI/24)}));
    const path:CncPath = {start:pts[0]!,segs:[
      {kind:"line",...pts[0]!},
      ...pts.slice(1).map(p=>({kind:"line" as const,...p})),
    ],closed:false};
    const result=fitF4gInnerArcs(path);
    expect(result.segs.some(s=>s.kind==="arc")).toBe(true);
    expect(result.segs.length).toBeLessThan(path.segs.length);
  });
  it("preserva quinas e linhas retas sem criar arcos artificiais",()=>{
    const path:CncPath={start:{x:0,y:0},segs:[{kind:"line",x:10,y:0},{kind:"line",x:20,y:0},{kind:"line",x:20,y:10},{kind:"line",x:20,y:20}],closed:false};
    expect(fitF4gInnerArcs(path).segs).toEqual(path.segs);
  });
  it("não modifica caminhos que já possuem arcos",()=>{
    const path:CncPath={start:{x:10,y:0},segs:[{kind:"arc",x:0,y:10,cx:0,cy:0,cw:false}],closed:false};
    expect(fitF4gInnerArcs(path)).toBe(path);
  });
});
