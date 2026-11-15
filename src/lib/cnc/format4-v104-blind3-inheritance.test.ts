import {describe,expect,it} from "vitest";
import JSZip from "jszip";
import {defaultProject} from "./demo";
import type {CNCOperation,Piece} from "./types";
import {FORMAT4_V104_LEGACY_BLIND_3MM} from "./format4-drill-reference";
import {reviewFormat4Drilling} from "./format4-drill-validator";
import {resolveFormat4G81Tool} from "./format4-tool-resolver";
import {parseFormat4ToolboxJson} from "./format4-toolbox";
import {parseFormat4OutfitAuditJson} from "./format4-toolchain";
import {buildFormat4ProfitH100,format4ProfitH100Zip} from "./format4-f4g";

const hole=(diameter=3,depth=1,type:CNCOperation["type"]="BLIND_HOLE"):CNCOperation=>({
  id:"bl-3",pieceId:"id-1",type,face:"TOP",x:100,y:100,
  width:null,height:null,diameter,depth,angle:null,tool:null,metadata:{},
});
const piece=(operations:CNCOperation[],thickness=15.5):Piece=>({
  id:"id-1",code:"B3",name:"Furo cego Ø3",width:500,height:350,
  thickness,material:"MDF",quantity:1,grainDirection:"none",rotationLocked:false,
  face:"TOP",edgeBanding:{top:false,bottom:false,left:false,right:false},
  origin:{file:"RHEX",line:1,jsonPath:null},operations,
});
const tool=(id:string,kind:"BlindDrill"|"ThroughDrill",diameter:number,rpm:number,feed=2000,ul=50)=>({
  type:kind,data:{
    ToolId:id,IsDrill:true,UsableDiameter:diameter,UsableLength:ul,
    MinRPM:3000,Max_RPM:6000,PworkingRPM:rpm,WorkingFeed:feed,
    EntryFeed:2000,ExitFeed:2000,Measures:[{Diameter:diameter,Length:ul}],
  },
});
const snapshot=(allowBD3=false)=>{
  const tools=[tool("TD_4","ThroughDrill",4,6000,2000,25),
    ...(allowBD3?[tool("BD_3","BlindDrill",3,4200,1500,50)]:[])];
  const slots=[{slot:"V104",toolId:"TD_4",outfitEquipped:"CTD_4",
    type:"ThroughDrill",diameterMm:4,toolPresentInLibrary:true,
    toolPenetrationMm:0,rpmDefaultOutfit:0},
    ...(allowBD3?[{slot:"V111",toolId:"BD_3",outfitEquipped:"CBD_3",
      type:"BlindDrill",diameterMm:3,toolPresentInLibrary:true,
      toolPenetrationMm:0,rpmDefaultOutfit:0}]:[]),
  ];
  return {
    toolbox:parseFormat4ToolboxJson(JSON.stringify({tools})),
    toolboxFilename:"Tools.json",
    outfit:parseFormat4OutfitAuditJson(JSON.stringify({
      source:"Tools.rar",outfitName:"Default",drillSlots:slots,
    })),outfitFilename:"Outfit.json",
  };
};
describe("F4Integrate - atribuição automática TD_4/V104 a BLIND Ø3",()=>{
  it("herda Ø3 com S6000/F2000/UL25/LL5 mas mantém ferramenta original passante identificada",()=>{
    expect(FORMAT4_V104_LEGACY_BLIND_3MM).toMatchObject({
      slot:"V104",sourceToolId:"TD_4",sourceOutfitId:"CTD_4",
      sourceDiameterMm:4,sourceKind:"THROUGH",targetDiameterMm:3,
      workingRpm:6000,workingFeedMmMin:2000,
      usableLengthMm:25,lanceLengthMm:5,shaftLengthMm:40,shaftDiameterMm:10,
      minRpm:3000,maxRpm:6000,dwellTimeSeconds:0, machiningApproved:false,
    });
    expect(resolveFormat4G81Tool(hole(),undefined)).toMatchObject({
      status:"NOT_IMPORTED",slots:["V104"],diameterMm:3,toolId:"TD_3_V104_REFERENCIA",
      rpm:6000,feedMmMin:2000,usableLengthMm:25,
    });
  });
  it("BLIND Ø3 ×1 mm: substitui erro antigo por HERDADO (referência) e G81D3 piloto",async()=>{
    const p=piece([hole()]);
    const old=JSON.stringify(p);
    const findings=reviewFormat4Drilling([p]);
    expect(findings.some(f=>f.code==="3MM_BLIND_OUTFIT_UNVERIFIED")).toBe(false);
    expect(findings.some(f=>f.code==="3MM_BLIND_V104_REFERENCIA_HERDADA"&&
      f.severity==="INFO"&&f.observedSlots.includes("V104"))).toBe(true);
    const r=buildFormat4ProfitH100(defaultProject(),[p]);
    expect(r.blocked).toHaveLength(0);
    expect(r.programs).toHaveLength(1);
    expect(r.programs[0]?.text).toContain("G90G81D3;0X100Y100Z-1F2000U0S6000");
    expect(r.programs[0]?.warnings.some(w=>w.includes("parâmetros herdados AUTOMATICAMENTE"))).toBe(true);
    const zip=await JSZip.loadAsync(await(await format4ProfitH100Zip(r)).arrayBuffer());
    const v104=await zip.file("F4G_BROCAS_3MM_CEGAS_HERANCA_V104.csv")!.async("string");
    expect(v104).toContain('"B3";"bl-3";"TOP";"3";"1";"V104";"TD_4";"THROUGH";"4"');
    expect(v104).toContain('"6000";"2000";"2000";"2000";"25";"5";"0"');
    expect(v104).toContain('"SIM_PILOTO"');
    expect(JSON.stringify(p)).toBe(old);
  });
  it("UL herdado limita profundidade cega Ø3 sem ultrapassar 25 mm mesmo se chapa espessa",()=>{
    const r=buildFormat4ProfitH100(defaultProject(),[piece([hole(3,26)],40)]);
    expect(r.programs).toHaveLength(0);
    expect(r.blocked[0]?.reason).toContain("3MM_BLIND_EXCEDE_UL_HERDADO");
  });
  it("com Toolbox histórico passante Ø4, a atribuição documental NÃO autoriza usar a broca como cega",()=>{
    const original=snapshot();
    const selected=resolveFormat4G81Tool(hole(),original);
    expect(selected).toMatchObject({
      status:"BLOCK",toolId:"TD_3_V104_REFERENCIA",
      slots:["V104"],rpm:6000,feedMmMin:2000,usableLengthMm:25,
    });
    const project=defaultProject();project.felderToolchain=original;
    const r=buildFormat4ProfitH100(project,[piece([hole()])]);
    expect(r.programs).toHaveLength(0);
    expect(r.blocked[0]?.reason).toContain("F4G_TOOLBOX_SEM_CORRESPONDENCIA");
  });
  it("quando existe BD_3 real no Toolbox + Outfit, usa RPM/F específicos em vez dos herdados",()=>{
    const project=defaultProject();project.felderToolchain=snapshot(true);
    const selected=resolveFormat4G81Tool(hole(),project.felderToolchain);
    expect(selected).toMatchObject({status:"MATCH",toolId:"BD_3",slots:["V111"],
      rpm:4200,feedMmMin:1500,usableLengthMm:50});
    const r=buildFormat4ProfitH100(project,[piece([hole()])]);
    expect(r.blocked).toHaveLength(0);
    expect(r.programs[0]?.text).toContain("G90G81D3;0X100Y100Z-1F1500U0S4200");
    expect(r.programs[0]?.warnings.some(w=>w.includes("parâmetros herdados AUTOMATICAMENTE"))).toBe(false);
  });
  it("furo passante Ø3 não é transformado em cego por atribuição de referência",()=>{
    const p=piece([hole(3,15.5,"THROUGH_HOLE")]);
    const r=buildFormat4ProfitH100(defaultProject(),[p]);
    expect(r.programs).toHaveLength(0);
    expect(r.blocked[0]?.reason).toContain("THROUGH_HOLE");
  });
});
