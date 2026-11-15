import {describe,expect,it} from "vitest";
import {parseFormat4ToolboxJson,format4ToolboxAuditCsv} from "./format4-toolbox";
import {buildFormat4ProfitH100} from "./format4-f4g";
import {defaultProject} from "./demo";
import type {Piece} from "./types";

// Valores técnicos retirados da amostra real toolbox.json BD_15 (sem copiar TreeImage).
const bd15={
  type:"BlindDrill",aggregate:null,joint:null,jointValue:null,toolPenetration:null,
  data:{
    ToolId:"BD_15",Description:"300-06-012_R/L Blind drill_15",
    IsDrill:true,UsableDiameter:15,UsableLength:50,TotalLengthFromCone:70,
    ShaftDiameter:10,ShaftLength:20,LanceLength:null,MinRPM:3000,
    Max_RPM:6000,PworkingRPM:4000,EntryFeed:2000,WorkingFeed:2000,
    ExitFeed:2000,DwellTime:0.5,RotDirection:2,
    Measures:[{Diameter:10,Length:20},{Diameter:15,Length:50}],
    TreeImage:"iVBORw0KGgoAAAAA", // Dado extenso ignorado pelo parser.
  },
};
const parse=(tools:unknown[])=>parseFormat4ToolboxJson("\uFEFF"+JSON.stringify({tools}));

describe("F4Toolbox: importação documental sem homologar CNC",()=>{
  it("lê a amostra real BD_15 mesmo com BOM, sem confundi-la com Ø3",()=>{
    const report=parse([bd15]);
    expect(report.toolCount).toBe(1);
    expect(report.tools[0]).toMatchObject({
      id:"BD_15",kind:"BLIND",rawType:"BlindDrill",isDrill:true,
      diameterMm:15,usableLengthMm:50,totalLengthMm:70,
      lanceLengthMm:null,minRpm:3000,maxRpm:6000,workingRpm:4000,
      entryFeed:2000,workingFeed:2000,exitFeed:2000,dwellTimeSeconds:0.5,
      measureCount:2,
    });
    expect(report.v104).toMatchObject({
      slot:"V104",oldDiameterMm:4,declaredReplacementMm:3,
      candidateToolIds:[],blindCandidateIds:[],throughCandidateIds:[],
      slotVerified:false,z0Validated:false,throughG81Validated:false,
      status:"NO_3MM_DRILL_IN_TOOLBOX",
    });
    expect(report.tools[0]?.findings).toHaveLength(0);
    expect(JSON.stringify(report)).not.toContain("TreeImage");
    expect(format4ToolboxAuditCsv(report)).not.toContain("iVBORw0");
  });
  it("reconhece Ø3 cega e passante sem afirmar que alguma foi montada na V104",()=>{
    const a={...bd15,data:{...bd15.data,ToolId:"BD_3",UsableDiameter:3,UsableLength:25}};
    const b={...bd15,type:"ThroughDrill",data:{...bd15.data,
      ToolId:"TD_3",UsableDiameter:3,UsableLength:25,LanceLength:3}};
    const result=parse([a,b]);
    expect(result.v104).toMatchObject({
      candidateToolIds:["BD_3","TD_3"],blindCandidateIds:["BD_3"],
      throughCandidateIds:["TD_3"],slotVerified:false,z0Validated:false,
      throughG81Validated:false,status:"3MM_TOOL_FOUND_UNVERIFIED",
    });
    expect(format4ToolboxAuditCsv(result)).toContain("CANDIDATA_3MM_SEM_OUTFIT_HOMOLOGADO");
  });
  it("não confunde Ø4 com Ø3 e exige tipo e IsDrill confiáveis",()=>{
    const old4={...bd15,data:{...bd15.data,ToolId:"CTD_4",UsableDiameter:4}};
    const notDrill={...bd15,data:{...bd15.data,ToolId:"BD_3X",UsableDiameter:3,IsDrill:false}};
    const unknown={...bd15,type:"SpecialCut",data:{...bd15.data,ToolId:"S3",UsableDiameter:3}};
    const result=parse([old4,notDrill,unknown]);
    expect(result.v104.candidateToolIds).toEqual(["S3"]);
    expect(result.v104.throughCandidateIds).toEqual([]);
    expect(result.findings.map(f=>f.code)).toContain("NOT_CONFIRMED_DRILL");
    expect(result.findings.map(f=>f.code)).toContain("DRILL_KIND_UNCONFIRMED");
  });
  it("sinaliza UL, LL, RPM e duplicatas sem copiar os valores de BD_15",()=>{
    const bad={...bd15,type:"ThroughDrill",data:{...bd15.data,
      ToolId:"BD_15",UsableDiameter:3,UsableLength:null,
      MinRPM:6500,Max_RPM:6000,PworkingRPM:20000}};
    const result=parse([bd15,bad]);
    expect(result.findings.map(f=>f.code)).toEqual(expect.arrayContaining([
      "TOOL_ID_DUPLICATE","UL_MISSING","LL_MISSING",
      "RPM_RANGE_INVALID","RPM_ABOVE_MAX",
    ]));
    expect(result.v104.candidateToolIds).toEqual([]);
  });
  it("rejeita JSON malformado, sem tools, entradas inválidas e arquivos enormes",()=>{
    expect(()=>parseFormat4ToolboxJson("\uFEFF{")).toThrow("JSON inválido");
    expect(()=>parseFormat4ToolboxJson('{"tools":{}}')).toThrow("lista tools");
    const r=parse([null,bd15]);
    expect(r.toolCount).toBe(1);
    expect(r.findings.some(f=>f.code==="INVALID_TOOL_ENTRY")).toBe(true);
    expect(()=>parseFormat4ToolboxJson("a".repeat(10_000_001))).toThrow("10 MB");
  });
  it("não muda a geração F4G e não converte o Ø3 em Ø4 ao auditar toolbox",()=>{
    const p:Piece={id:"p",code:"p",name:"p",width:300,height:300,
      thickness:15,material:"MDF",quantity:1,grainDirection:"none",rotationLocked:false,
      face:"TOP",edgeBanding:{top:false,bottom:false,left:false,right:false},
      origin:{file:"teste",line:null,jsonPath:null},operations:[{
        id:"f",pieceId:"p",type:"BLIND_HOLE",face:"TOP",x:50,y:50,
        width:null,height:null,diameter:3,depth:5,angle:null,tool:null,metadata:{},
      }]};
    const before=buildFormat4ProfitH100(defaultProject(),[p]);
    parse([bd15]);
    const after=buildFormat4ProfitH100(defaultProject(),[p]);
    expect(after.programs).toEqual(before.programs);
    expect(after.blocked).toEqual(before.blocked);
    expect(after.programs[0]?.text).toContain("G90G81D3;0");
    expect(after.programs[0]?.text).not.toContain("G90G81D4;0");
  });
});
