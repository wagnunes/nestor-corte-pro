import {describe,expect,it} from "vitest";
import JSZip from "jszip";
import {defaultProject} from "./demo";
import type {Piece,Project,CNCOperation} from "./types";
import {parseFormat4ToolboxJson} from "./format4-toolbox";
import {parseFormat4OutfitAuditJson} from "./format4-toolchain";
import {resolveFormat4G81Tool} from "./format4-tool-resolver";
import {buildFormat4ProfitH100,format4ProfitH100Zip} from "./format4-f4g";

const rawTool=(id:string,type:string,diameter:number,rpm:number,feed=2000,ul=50)=>({
  type,
  data:{
    ToolId:id,IsDrill:true,UsableDiameter:diameter,UsableLength:ul,
    MinRPM:3000,Max_RPM:6000,PworkingRPM:rpm,WorkingFeed:feed,
    EntryFeed:2000,ExitFeed:2000,Measures:[{Length:ul,Diameter:diameter}],
  },
});
const rawSlot=(slot:string,toolId:string,diameterMm:number,type="BlindDrill")=>({
  slot,toolId,outfitEquipped:"C"+toolId,toolPresentInLibrary:true,
  type,diameterMm,toolPenetrationMm:0,rpmDefaultOutfit:0,
});
const mockSnapshot=(
  tools=[rawTool("BD_15","BlindDrill",15,4000),
    rawTool("BD_35","BlindDrill",35,4500),
    rawTool("BD_5","BlindDrill",5,6000),
    rawTool("TD_4","ThroughDrill",4,6000)],
  slots=[rawSlot("V105","BD_15",15),rawSlot("V112","BD_35",35),
    rawSlot("V102","BD_5",5),rawSlot("V106","BD_5",5),
    rawSlot("V104","TD_4",4,"ThroughDrill")],
)=>({
  toolbox:parseFormat4ToolboxJson(JSON.stringify({tools})),
  toolboxFilename:"F4Toolbox_Tools_15_brocas_para_Nestor.json",
  outfit:parseFormat4OutfitAuditJson(JSON.stringify({
    source:"Tools.rar",outfitName:"def",drillSlots:slots,
  })),
  outfitFilename:"F4Toolbox_Tools_Outfit_auditoria.json",
});
const hole=(diameter:number,depth:number,x=100,y=100,type="BLIND_HOLE"):CNCOperation=>({
  id:"h"+diameter,pieceId:"p",type:type as CNCOperation["type"],
  face:"TOP",x,y,depth,diameter,width:null,height:null,angle:null,tool:null,metadata:{},
});
const piece=(operations:CNCOperation[]):Piece=>({
  id:"p",code:"TEST_BROCAS",name:"TESTE",width:500,height:350,thickness:18.5,
  material:"MDF",quantity:1,grainDirection:"none",rotationLocked:false,
  edgeBanding:{top:false,bottom:false,left:false,right:false},
  face:"TOP",origin:{file:"amostra",line:1,jsonPath:null},operations,
});
const project=(snap:ReturnType<typeof mockSnapshot>):Project=>({
  ...defaultProject(),felderToolchain:snap,
});

describe("F4Integrate compatível com PworkingRPM e WorkingFeed do Toolbox",()=>{
  it("exporta Ø15 com S4000 e F2000 associados a BD_15/V105",async()=>{
    const r=buildFormat4ProfitH100(project(mockSnapshot()),[piece([hole(15,13)])]);
    expect(r.blocked).toHaveLength(0);
    expect(r.programs).toHaveLength(1);
    expect(r.programs[0]?.text).toContain("G90G81D15;0X100Y100Z-13F2000U0S4000");
    expect(r.programs[0]?.text).not.toContain("G90G81D15;0X100Y100Z-13F2000U0S6000");
    expect(r.programs[0]?.warnings.some(w=>w.includes("BD_15 em V105"))).toBe(true);
    expect(r.toolchainAudit?.quarantinedPrograms).toEqual([]);
    expect(r.toolchainAudit?.findings.some(x=>x.code==="RPM_DIVERGE_DO_TOOLBOX")).toBe(false);
    // O catálogo convertido contém brocas; não bloquear G241T1004 pela falta de fresas.
    expect(r.toolchainAudit?.findings.some(x=>x.code==="FRESA_T_NAO_COMPROVADA")).toBe(true);
    const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(r)).arrayBuffer());
    const g81=await zip.file("F4G/TEST_BROCAS.f4g")!.async("string");
    const csv=await zip.file("F4G_HOMOLOGACAO_TODAS_FERRAMENTAS.csv")!.async("string");
    expect(g81).toContain("Z-13F2000U0S4000");
    expect(csv).toContain('"4000";"4000";"2000";"2000"');
  });
  it("usa S4500 Ø35 e S6000 Ø5 no mesmo programa, sem herdar RPM da Ø15",()=>{
    const r=buildFormat4ProfitH100(project(mockSnapshot()),
      [piece([hole(15,13,40,40),hole(35,5,150,160),hole(5,4,200,200)])]);
    expect(r.blocked).toEqual([]);
    expect(r.programs[0]?.text).toContain("G90G81D15;0X40Y40Z-13F2000U0S4000");
    expect(r.programs[0]?.text).toContain("G90G81D35;0X150Y160Z-5F2000U0S4500");
    expect(r.programs[0]?.text).toContain("G90G81D5;0X200Y200Z-4F2000U0S6000");
  });
  it("também respeita WorkingFeed individual sem alterar o diâmetro",()=>{
    const snap=mockSnapshot([rawTool("BD_15","BlindDrill",15,4000,1300)]);
    const op=hole(15,10);
    expect(resolveFormat4G81Tool(op,snap)).toMatchObject({
      status:"MATCH",toolId:"BD_15",rpm:4000,feedMmMin:1300,slots:["V105"],
    });
    const r=buildFormat4ProfitH100(project(snap),[piece([op])]);
    expect(r.programs[0]?.text).toContain("G90G81D15;0X100Y100Z-10F1300U0S4000");
  });
  it("não gera G81 Ø15 se Toolbox foi importado sem Outfit",()=>{
    const snap=mockSnapshot();
    const r=buildFormat4ProfitH100({
      ...defaultProject(),felderToolchain:{toolbox:snap.toolbox,
        toolboxFilename:"toolbox.json"},
    },[piece([hole(15,13)])]);
    expect(r.programs).toHaveLength(0);
    expect(r.blocked[0]?.reason).toContain("Toolbox importado sem auditoria do Outfit");
  });
  it("bloqueia broca Ø3 ainda ausente e broca Ø4 sem posição cega confirmada",()=>{
    const snap=mockSnapshot();
    const r3=buildFormat4ProfitH100(project(snap),[piece([hole(3,1)])]);
    const r4=buildFormat4ProfitH100(project(snap),[piece([hole(4,2)])]);
    expect(r3.programs).toHaveLength(0);
    expect(r4.programs).toHaveLength(0);
    expect(r3.blocked[0]?.reason).toContain("F4G_TOOLBOX_SEM_CORRESPONDENCIA");
    expect(r4.blocked[0]?.reason).toContain("NO_OUTFIT_SLOT");
    expect(snap.outfit.v104Replacement3mmRegisteredInSnapshot).toBe(false);
  });
  it("mantém passante Ø3 bloqueado e exporta Ø15 parcial com vínculo Toolbox e Outfit",()=>{
    const snap=mockSnapshot();
    const through=buildFormat4ProfitH100(project(snap),
      [piece([hole(3,18.5,100,100,"THROUGH_HOLE")])]);
    const partial=buildFormat4ProfitH100(project(snap),
      [piece([hole(15,13,3,100)])]);
    expect(through.programs).toHaveLength(0);
    expect(partial.programs).toHaveLength(1);
    expect(through.blocked[0]?.reason).toContain("THROUGH_HOLE");
    expect(partial.programs[0]?.text).toContain("G90G81D15;0X3Y100Z-13");
    expect(partial.programs[0]?.text).toContain("S4000");
    expect(partial.blocked).toHaveLength(0);
  });
  it("não escolhe arbitrariamente entre duas brocas de Ø15 ou ToolId repetido",()=>{
    const snap=mockSnapshot([
      rawTool("BD_15","BlindDrill",15,4000),
      rawTool("BD_15_B","BlindDrill",15,4100),
    ],[rawSlot("V105","BD_15",15),rawSlot("V108","BD_15_B",15)]);
    const s=resolveFormat4G81Tool(hole(15,13),snap);
    expect(s.status).toBe("BLOCK");
    expect(s.reason).toContain("Ferramentas distintas");
    const bad=mockSnapshot([
      rawTool("BD_15","BlindDrill",15,4000),
      rawTool("BD_15","BlindDrill",15,4000),
    ],[rawSlot("V105","BD_15",15)]);
    expect(resolveFormat4G81Tool(hole(15,13),bad).status).toBe("BLOCK");
  });
  it("bloqueia parâmetro de ferramenta fora dos limites e profundidade > UL",()=>{
    const invalid=mockSnapshot([rawTool("BD_15","BlindDrill",15,7000)]);
    expect(resolveFormat4G81Tool(hole(15,13),invalid).status).toBe("BLOCK");
    const valid=mockSnapshot();
    expect(resolveFormat4G81Tool(hole(15,51),valid).status).toBe("BLOCK");
    expect(buildFormat4ProfitH100(project(valid),[piece([hole(15,51)])]).programs).toHaveLength(0);
  });
  it("mantém o G81 legado quando não há catálogo, mas identifica que não está homologado",()=>{
    const r=buildFormat4ProfitH100(defaultProject(),[piece([hole(15,13)])]);
    expect(r.programs[0]?.text).toContain("G90G81D15;0X100Y100Z-13F2000U0S4000");
    expect(r.programs[0]?.warnings.some(x=>x.includes("tool15mm.json"))).toBe(true);
  });
});
