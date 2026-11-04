import { describe,expect,it } from "vitest";
import JSZip from "jszip";
import { reviewFormat4Through3mm } from "./format4-through-3mm-audit";
import { format4ProfitH100Zip } from "./format4-f4g";
import type { Format4DrillFinding } from "./format4-drill-validator";

const finding = (overrides:Partial<Format4DrillFinding>={}):Format4DrillFinding=>({
  pieceCode:"9445",pieceId:"piece-9445",operationId:"op-through-1",kind:"THROUGH",
  diameterMm:3,depthMm:15.5,face:"TOP",
  code:"THROUGH_NOT_IMPLEMENTED",severity:"BLOCK",message:"Não homologado",
  referenceToolIds:[],observedSlots:[],...overrides,
});

describe("auditoria específica de passantes Ø3",()=>{
  it("consolida múltiplos avisos por operação, preservando face e profundidade",()=>{
    const result=reviewFormat4Through3mm([
      finding(),finding({code:"NO_LIBRARY_DRILL"}),
      finding({code:"Z0_UNVERIFIED",severity:"REVIEW"}),
      finding({pieceId:"piece-9446",pieceCode:"9446",operationId:"op-through-2",depthMm:18.5}),
      finding({pieceId:"piece-9447",pieceCode:"9447",operationId:"op-blind",kind:"BLIND"}),
      finding({pieceId:"piece-9448",pieceCode:"9448",operationId:"op-other",diameterMm:4}),
    ]);
    expect(result).toHaveLength(2);
    expect(result.map(r=>r.depthMm)).toEqual([15.5,18.5]);
    expect(result.every(r=>r.status==="NAO_HOMOLOGADO")).toBe(true);
  });
  it("exporta lista de homologação mas não gera nenhum F4G de passante",async()=>{
    const result={programs:[],blocked:[{code:"9445",reason:"Furo passante não homologado"}],
      drillFindings:[finding(),finding({code:"NO_LIBRARY_DRILL"})]};
    const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
    const csv=await zip.file("F4G_PASSANTES_3MM_HOMOLOGACAO.csv")!.async("string");
    expect(csv).toContain('"9445";"op-through-1";"TOP";"3";"15.5";"NAO_HOMOLOGADO"');
    expect(csv.match(/"op-through-1"/g)).toHaveLength(1);
    expect(zip.file("F4G/9445.f4g")).toBeNull();
  });
});
