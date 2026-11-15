import {describe,expect,it} from "vitest";
import JSZip from "jszip";
import {defaultProject} from "./demo";
import type {CNCOperation,Piece} from "./types";
import {buildFormat4ProfitH100,format4ProfitH100Zip} from "./format4-f4g";
import {FORMAT4_REFERENCE_DRILLS,FORMAT4_REFERENCE_OUTFIT,FORMAT4_DRILL_REFERENCE} from "./format4-drill-reference";
import {reviewFormat4Drilling,format4DrillFindingCounts} from "./format4-drill-validator";

const drill=(patch:Partial<CNCOperation>={}):CNCOperation=>({
  id:"op-1",pieceId:"p-1",type:"BLIND_HOLE",x:50,y:50,width:null,height:null,
  diameter:8,depth:10,angle:null,face:"TOP",tool:null,metadata:{},
  ...patch,
});
const part=(ops:CNCOperation[]=[drill()],patch:Partial<Piece>={}):Piece=>({
  id:"p-1",code:"6078",name:"Peça",material:"MDF",width:300,height:200,
  thickness:18,quantity:1,grainDirection:"none",rotationLocked:false,
  face:"TOP",edgeBanding:{top:false,bottom:false,left:false,right:false},
  operations:ops,origin:{file:"test",line:1,jsonPath:null},...patch,
});

describe("brocas F4Toolbox / F4Integrate: validação documental",()=>{
  it("reflete diâmetro e UL/LL do Parameters sem aprovar usinagem",()=>{
    const b=FORMAT4_REFERENCE_DRILLS.find(d=>d.id==="BD_8")!;
    const t=FORMAT4_REFERENCE_DRILLS.find(d=>d.id==="TD_4")!;
    expect(b).toMatchObject({kind:"BLIND",diameterMm:8,usableLengthMm:50,lancetLengthMm:null});
    expect(t).toMatchObject({kind:"THROUGH",diameterMm:4,usableLengthMm:25,lancetLengthMm:5});
    expect(FORMAT4_REFERENCE_OUTFIT.find(x=>x.slot==="V101")?.diameterMm).toBe(8);
    expect(FORMAT4_DRILL_REFERENCE.actualMachineInventoryValidated).toBe(false);
    expect(FORMAT4_DRILL_REFERENCE.z0Validated).toBe(false);
  });
  it("marca broca Ø8 cadastrada como referência, sem selecionar ferramenta",()=>{
    const findings=reviewFormat4Drilling([part()]);
    expect(findings.some(f=>f.code==="OUTFIT_NOT_VERIFIED"&&f.observedSlots.includes("V101"))).toBe(true);
    expect(findings.some(f=>f.code==="Z0_UNVERIFIED")).toBe(true);
    expect(findings.some(f=>f.severity==="BLOCK")).toBe(false);
    const exported=buildFormat4ProfitH100(defaultProject(),[part()]);
    expect(exported.programs).toHaveLength(1);
    expect(exported.programs[0]?.text).toContain("G90G81D8;0X50Y50Z-10");
    expect(exported.programs[0]?.text).not.toContain("V101");
  });
  it("reconhece broca Ø3 informada pelo operador e mantém G81D3 cego sem converter Ø4",async()=>{
    const original=part([drill({diameter:3})]);
    const snapshot=JSON.stringify(original);
    const results=reviewFormat4Drilling([original]);
    expect(results.some(f=>f.code==="OPERATOR_REPORTED_3MM_TOOL"&&f.severity==="INFO")).toBe(true);
    expect(results.some(f=>f.code==="3MM_BLIND_OUTFIT_UNVERIFIED")).toBe(false);
    expect(results.some(f=>f.code==="3MM_BLIND_V104_REFERENCIA_HERDADA"&&f.severity==="INFO"&&
      f.observedSlots.includes("V104")&&f.message.includes("S6000 F2000 UL=25 LL=5"))).toBe(true);
    expect(results.some(f=>f.code==="NO_LIBRARY_DRILL")).toBe(false);
    expect(results.some(f=>f.code==="NO_OUTFIT_SLOT")).toBe(false);
    expect(format4DrillFindingCounts(results).noLibraryTool).toBe(0);
    const exported=buildFormat4ProfitH100(defaultProject(),[original]);
    expect(exported.blocked).toHaveLength(0);
    expect(exported.programs).toHaveLength(1);
    expect(exported.programs[0]?.text).toContain("G90G81D3;0X50Y50Z-10");
    expect(exported.programs[0]?.text).not.toContain("G90G81D4;");
    expect(exported.programs[0]?.warnings.some(w=>w.includes("BROCA Ø3 mm INFORMADA COMO DISPONÍVEL"))).toBe(true);
    const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(exported)).arrayBuffer());
    expect(await zip.file("F4G_VERIFICACAO_FURACAO.csv")!.async("string")).toContain("OPERATOR_REPORTED_3MM_TOOL");
    expect(await zip.file("F4G_MANIFESTO.csv")!.async("string")).toContain("BROCA Ø3 mm INFORMADA COMO DISPONÍVEL");
    expect(JSON.stringify(original)).toBe(snapshot);
  });
  it("bloqueia furo cego Ø3 acima do UL de 25 mm herdado da V104",()=>{
    const sample=part([drill({diameter:3,depth:26})],{thickness:36});
    const findings=reviewFormat4Drilling([sample]);
    expect(findings.some(f=>f.code==="3MM_BLIND_EXCEDE_UL_HERDADO"&&f.severity==="BLOCK")).toBe(true);
    const exported=buildFormat4ProfitH100(defaultProject(),[sample]);
    expect(exported.programs).toHaveLength(0);
    expect(exported.blocked[0]?.reason).toContain("3MM_BLIND_EXCEDE_UL_HERDADO");
  });
  it("reconhece Ø3 também para passante, mas NÃO produz G81 cego nem libera sintaxe passante",()=>{
    const original=part([drill({id:"through-3",type:"THROUGH_HOLE",diameter:3,depth:19})]);
    const results=reviewFormat4Drilling([original]);
    expect(results.some(f=>f.code==="NO_LIBRARY_DRILL")).toBe(false);
    expect(results.some(f=>f.code==="OPERATOR_REPORTED_3MM_TOOL")).toBe(true);
    expect(results.some(f=>f.code==="3MM_V104_REPLACEMENT_REPORTED" && f.observedSlots.includes("V104"))).toBe(true);
    expect(results.some(f=>f.code==="THROUGH_NOT_IMPLEMENTED"&&f.severity==="BLOCK")).toBe(true);
    const exported=buildFormat4ProfitH100(defaultProject(),[original]);
    expect(exported.programs).toHaveLength(0);
    expect(exported.blocked[0]?.reason).toContain("THROUGH_HOLE Ø3");
    expect(exported.blocked[0]?.reason).toContain("não homologados");
    expect(exported.through3mmEvidence).toHaveLength(1);
    expect(exported.through3mmEvidence?.[0]?.diameterMm).toBe(3);
  });
  it("documenta troca física V104 Ø4→Ø3 sem importar parâmetros antigos ou alterar outros diâmetros",async()=>{
    const original=part([drill({diameter:3,type:"THROUGH_HOLE",depth:19})]);
    const exported=buildFormat4ProfitH100(defaultProject(),[original]);
    expect(exported.programs).toHaveLength(0);
    const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(exported)).arrayBuffer());
    const csv=await zip.file("F4G_SUBSTITUICAO_BROCA_V104.csv")!.async("string");
    expect(csv).toContain('"V104";"CTD_4";"4";"3";"NAO"');
    expect(csv).toContain("TROCA_INFORMADA_NA_MESMA_POSICAO_SEM_HOMOLOGACAO");
    expect(csv).not.toContain("BD_3");
    expect(original.operations[0]?.diameter).toBe(3);
    const old4=reviewFormat4Drilling([part([drill({type:"THROUGH_HOLE",diameter:4,depth:19})])]);
    expect(old4.some(f=>f.code==="NO_OUTFIT_SLOT")).toBe(true);
    expect(old4.some(f=>f.observedSlots.includes("V104"))).toBe(false);
    const new3=reviewFormat4Drilling([original]);
    expect(new3.some(f=>f.code==="3MM_V104_REPLACEMENT_REPORTED" && f.observedSlots.includes("V104"))).toBe(true);
    expect(new3.some(f=>f.code==="THROUGH_NOT_IMPLEMENTED")).toBe(true);
  });
  it("mantém passante TOP bloqueado e ignora a face inferior",()=>{
    const through=buildFormat4ProfitH100(defaultProject(),[part([drill({diameter:3,type:"THROUGH_HOLE",depth:19})])]);
    expect(through.programs).toHaveLength(0);
    expect(through.blocked).toHaveLength(1);
    const bottom=buildFormat4ProfitH100(defaultProject(),[part([drill({diameter:3,face:"BOTTOM"})])]);
    expect(bottom.programs).toHaveLength(1);
    expect(bottom.blocked).toHaveLength(0);
    expect(bottom.ignoredFaceAHoles?.[0]?.reason).toBe("FACE_B");
    expect(bottom.programs[0]!.text).not.toContain("G90G81");
  });
  it("bloqueia broca Ø4 cega sem posição equivalente no Outfit de referência",()=>{
    const results=reviewFormat4Drilling([part([drill({diameter:4})])]);
    expect(results.some(f=>f.code==="NO_OUTFIT_SLOT"&&f.severity==="BLOCK")).toBe(true);
    const exported=buildFormat4ProfitH100(defaultProject(),[part([drill({diameter:4})])]);
    expect(exported.programs).toHaveLength(0);
    expect(exported.blocked[0]?.reason).toContain("NO_OUTFIT_SLOT");
  });
  it("bloqueia profundidade superior ao UL de referência (50 mm, broca cega Ø8)",()=>{
    const piece=part([drill({depth:55})],{thickness:80});
    expect(reviewFormat4Drilling([piece]).some(f=>f.code==="DEPTH_EXCEEDS_REFERENCE_UL")).toBe(true);
    const exported=buildFormat4ProfitH100(defaultProject(),[piece]);
    expect(exported.programs).toHaveLength(0);
    expect(exported.blocked[0]?.reason).toContain("UL de referência");
  });
  it("não confunde broca passante de Ø4 e broca cega de Ø4",()=>{
    const piece=part([drill({type:"THROUGH_HOLE",diameter:4,depth:19})]);
    const checks=reviewFormat4Drilling([piece]);
    expect(checks.some(f=>f.code==="THROUGH_NOT_IMPLEMENTED"&&f.kind==="THROUGH")).toBe(true);
    expect(checks.some(f=>f.code==="NO_OUTFIT_SLOT"&&f.severity==="BLOCK")).toBe(true);
    expect(checks.some(f=>f.code==="OUTFIT_NOT_VERIFIED" && f.observedSlots.includes("V104"))).toBe(false);
    expect(checks.some(f=>f.code==="Z0_UNVERIFIED")).toBe(true);
    expect(buildFormat4ProfitH100(defaultProject(),[piece]).programs).toHaveLength(0);
  });
  it("ignora face desconhecida e inferior apenas no pós F4, sem modificar validador compartilhado",()=>{
    for(const face of ["BOTTOM","unknown"] as const) {
      const piece=part([drill({face})]);
      expect(reviewFormat4Drilling([piece]).some(f=>f.code==="FACE_NOT_TOP"&&f.severity==="BLOCK")).toBe(true);
      const result=buildFormat4ProfitH100(defaultProject(),[piece]);
      expect(result.programs).toHaveLength(1);
      expect(result.ignoredFaceAHoles).toHaveLength(1);
      expect(result.programs[0]!.text).not.toContain("G90G81");
    }
  });
  it("inclui diagnóstico de peças bloqueadas e aptas no ZIP junto da planilha",async()=>{
    const valid=part(),blocked=part([drill({id:"op-2",diameter:4,depth:55})],{id:"p-2",code:"6080",thickness:80});
    const result=buildFormat4ProfitH100(defaultProject(),[valid,blocked]);
    const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
    expect(zip.file("F4G/Lista de pecas Felder.xlsx")).not.toBeNull();
    expect(zip.file("F4G_VERIFICACAO_FURACAO.csv")).not.toBeNull();
    const text=await zip.file("F4G_VERIFICACAO_FURACAO.csv")!.async("string");
    expect(text).toContain("6078");
    expect(text).toContain("6080");
    expect(text).toContain("Z0_UNVERIFIED");
    expect(text).toContain("DEPTH_EXCEEDS_REFERENCE_UL");
  });
});
