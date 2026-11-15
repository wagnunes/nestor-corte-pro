import {describe,expect,it} from "vitest";
import JSZip from "jszip";
import {defaultProject} from "./demo";
import {buildFormat4ProfitH100Complete,format4ProfitH100Zip} from "./format4-f4g";
import {parseFormat4ToolboxJson} from "./format4-toolbox";
import {parseFormat4OutfitAuditJson,type Format4ToolchainSnapshot} from "./format4-toolchain";
import {reviewFormat4FaceAThrough3mm,validateFormat4Through3mmOutfitReference} from "./format4-through-3mm-evidence";
import type {Piece} from "./types";

const piece:Piece={
  id:"p1",code:"9598",name:"Passante",material:"MDF",width:500,height:350,
  thickness:15.5,quantity:1,grainDirection:"none",rotationLocked:false,face:"TOP",
  edgeBanding:{top:false,bottom:false,left:false,right:false},
  origin:{file:"lote.rhex",line:null,jsonPath:null},
  operations:[{id:"h1",pieceId:"p1",type:"THROUGH_HOLE",face:"TOP",x:20,y:25,
    width:null,height:null,diameter:3,depth:15.5,angle:null,tool:null,
    metadata:{source:"rhex",rhexRawFace:"Upper"}}],
};
// Synthetic imported JSON fixtures; not claims of physical mounting on H100.
const snapshot=(ul:number|null=25,ll:number|null=5,diameter=3,id="TD_3"):Format4ToolchainSnapshot=>({
  toolboxFilename:"toolbox.json",outfitFilename:"outfit.json",
  toolbox:parseFormat4ToolboxJson(JSON.stringify({tools:[{type:"ThroughDrill",data:{
    ToolId:id,IsDrill:true,UsableDiameter:diameter,UsableLength:ul,LanceLength:ll,
    PworkingRPM:6000,WorkingFeed:2000,Measures:[{}],
  }}]})),
  outfit:parseFormat4OutfitAuditJson(JSON.stringify({outfitName:"H100",drillSlots:[{
    slot:"V104",toolId:id,outfitEquipped:id==="TD_4"?"CTD_4":"CTD_3",
    type:"ThroughDrill",diameterMm:diameter,toolPresentInLibrary:true,
    toolPenetrationMm:0.2,
  }]})),
});
const audit=(s?:Format4ToolchainSnapshot,p:Piece=piece)=>
  validateFormat4Through3mmOutfitReference(reviewFormat4FaceAThrough3mm([p]),s);

describe("referência documental Outfit −0,2 mm para passantes Ø3",()=>{
  it("calcula offset -0.2 e 15.5 -> -15.7 sem alterar a profundidade declarada",()=>{
    expect(audit()[0]).toMatchObject({offset_validacao_outfit_mm:-0.2,z_referencia_outfit_mm:-15.7});
    expect(piece.operations[0]?.depth).toBe(15.5);
  });
  it("sem snapshot fica pendente com UL/LL e Z0 não verificados",()=>{
    expect(audit()[0]).toMatchObject({status:"PENDENTE_VALIDACAO_OUTFIT",slot:null,
      toolId:null,ulMm:null,llMm:null,z0Status:"NAO_VERIFICADO",releasedForProduction:0});
    expect(audit()[0]?.reason).toContain("OUTFIT_NAO_IMPORTADO");
  });
  it("V104 antigo Ø4 não empresta UL/LL de TD_4",()=>{
    expect(audit(snapshot(25,5,4,"TD_4"))[0]).toMatchObject({
      status:"PENDENTE_VALIDACAO_OUTFIT",toolId:"TD_4",ulMm:null,llMm:null,
      ulComparison:"PENDENTE",llComparison:"PENDENTE",
    });
  });
  it("Ø3 importado e vinculado compara UL 15.7 e LL 0.2 mas não libera produção",()=>{
    expect(audit(snapshot(15.7,0.2))[0]).toMatchObject({slot:"V104",toolId:"TD_3",
      ulMm:15.7,llMm:0.2,toolPenetrationMm:0.2,
      ulComparison:"SUFICIENTE_DOCUMENTAL",llComparison:"COMPATIVEL_COM_REFERENCIA",
      status:"PENDENTE_VALIDACAO_OUTFIT",z0Status:"NAO_VERIFICADO",releasedForProduction:0});
  });
  it("UL menor que espessura+0.2 é revisão bloqueada",()=>{
    expect(audit(snapshot(15.6999,0.2))[0]).toMatchObject({
      ulComparison:"INSUFICIENTE",status:"REVISAO_BLOQUEADA",releasedForProduction:0});
  });
  it("LL=5 torna insuficientes os 0.2 mesmo com UL=25",()=>{
    expect(audit(snapshot())[0]).toMatchObject({ulMm:25,llMm:5,
      ulComparison:"SUFICIENTE_DOCUMENTAL",llComparison:"PONTA_NAO_ATRAVESSA_COM_0_2",
      status:"REVISAO_BLOQUEADA",releasedForProduction:0});
    expect(audit(snapshot())[0]?.reason).toContain("PONTA_NAO_ATRAVESSA_COM_0_2");
  });
  it.each([[null,0.2,"UL_NAO_INFORMADO_OU_NAO_VERIFICADO"],
    [25,null,"LL_NAO_INFORMADO_OU_NAO_VERIFICADO"]] as const)(
    "UL/LL ausente é pendência objetiva (%s/%s)",(ul,ll,reason)=>{
      expect(audit(snapshot(ul,ll))[0]?.reason).toContain(reason);
      expect(audit(snapshot(ul,ll))[0]?.status).toBe("PENDENTE_VALIDACAO_OUTFIT");
    });
  it("sem vínculo com Toolbox não compara dados e sem penetração relata pendência",()=>{
    const s=snapshot(25,0.2);
    const slot=s.outfit?.drillSlots[0];
    if(!slot)throw Error("fixture sem V104");
    slot.toolPresentInLibrary=false;
    slot.toolPenetrationMm=null;
    expect(audit(s)[0]).toMatchObject({ulMm:null,llMm:null,status:"PENDENTE_VALIDACAO_OUTFIT"});
    expect(audit(s)[0]?.reason).toContain("VINCULO_V104_TOOLBOX_NAO_VERIFICADO");
    expect(audit(s)[0]?.reason).toContain("PENETRACAO_OUTFIT_NAO_INFORMADA_OU_NAO_VERIFICADA");
  });
  it("sem espessura não inventa Z de referência",()=>{
    expect(audit(snapshot(25,0.2),{...piece,thickness:null})[0]).toMatchObject({
      z_referencia_outfit_mm:null,ulComparison:"PENDENTE",status:"PENDENTE_VALIDACAO_OUTFIT"});
  });
  it("aplica comparação por operação reproduzível sem mutar entradas",()=>{
    const s=snapshot();
    const p={...piece,operations:[...piece.operations,
      {...piece.operations[0],id:"h2"} as Piece["operations"][number]]};
    const before=JSON.stringify({s,p});
    const first=audit(s,p);
    expect(first.map(r=>r.operationId)).toEqual(["h1","h2"]);
    expect(first.map(r=>r.llComparison)).toEqual([
      "PONTA_NAO_ATRAVESSA_COM_0_2","PONTA_NAO_ATRAVESSA_COM_0_2"]);
    expect(audit(s,p)).toEqual(first);
    expect(JSON.stringify({s,p})).toBe(before);
  });
  it.each([false,true])("ZIP inclui auditoria mesmo sem Outfit (%s), sem passantes CNC",async imported=>{
    const project=defaultProject();
    if(imported)project.felderToolchain=snapshot();
    const before=JSON.stringify({project,piece});
    const result=buildFormat4ProfitH100Complete(project,[piece]);
    expect(result.programs).toHaveLength(0);
    expect(result.through3mmOutfitValidation?.[0]?.releasedForProduction).toBe(0);
    const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
    const file=zip.file("F4G_PASSANTES_3MM_VALIDACAO_OUTFIT_MENOS_0_2.csv");
    if(!file)throw Error("CSV de auditoria ausente");
    const csv=await file.async("string");
    expect(csv).toContain('"9598";"p1";"h1";"15.5";"-0.2";"-15.7"');
    expect(csv).toContain(imported?"PONTA_NAO_ATRAVESSA_COM_0_2":"OUTFIT_NAO_IMPORTADO");
    expect(zip.file(/^F4G\/.*\.f4g$/i)).toHaveLength(0);
    expect(zip.file(/^F4G_PASSANTES_3MM_SIMULACAO\/.*\.f4g$/i)).toHaveLength(0);
    expect(JSON.stringify({project,piece})).toBe(before);
  });
});