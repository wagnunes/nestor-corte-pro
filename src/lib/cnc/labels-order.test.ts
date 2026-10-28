import { describe, expect, it } from "vitest";
import { orderLabelsByCutLayout, type LabelData } from "./labels";
import type { NestingResult } from "./types";

describe("sequência de etiquetas pela chapa", () => {
  const labels = [
    { key: "1-A#1", instanceLabel: "1.A", code: "ABC" },
    { key: "1-B#1", instanceLabel: "1.B", code: "DEF" },
    { key: "1-C#1", instanceLabel: "1.C", code: "GHI" },
    { key: "1-sobra-1", instanceLabel: "SOBRA", code: "S1" },
    { key: "2-D#1", instanceLabel: "1.D", code: "JKL" },
  ] as LabelData[];
  const nesting = { sheets: [
    {index:1,items:[
      {instanceId:"A#1",x:600,y:10,height:100},
      {instanceId:"B#1",x:20,y:10,height:100},
      {instanceId:"C#1",x:20,y:300,height:100},
    ]},
    {index:2,items:[{instanceId:"D#1",x:10,y:10,height:100}]},
  ]} as NestingResult;
  it("ordena por chapa, faixa de baixo para cima e X crescente",()=>{
    const ordered=orderLabelsByCutLayout(labels,nesting);
    expect(ordered.map(l=>l.key)).toEqual(["1-B#1","1-A#1","1-C#1","1-sobra-1","2-D#1"]);
    expect(ordered.map(l=>l.code).sort()).toEqual(labels.map(l=>l.code).sort());
  });
  it("preserva ordem sem plano de corte",()=>{
    expect(orderLabelsByCutLayout(labels,null)).toEqual(labels);
  });
});
