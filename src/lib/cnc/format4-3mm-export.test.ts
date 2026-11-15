import {describe,expect,it} from "vitest";
import JSZip from "jszip";
import {defaultProject} from "./demo";
import {buildFormat4ProfitH100Complete,format4ProfitH100Zip} from "./format4-f4g";
import {generateFormat4ThreeMmDxf,reviewFormat4ThreeMm,format4ThreeMmSummary} from "./format4-3mm-export";
import {parseFormat4ToolboxJson} from "./format4-toolbox";
import type {CNCOperation,Piece} from "./types";

const hole=(id:string,type:CNCOperation["type"],x=30,y=30,depth=5):CNCOperation=>({
  id,pieceId:"P",type,face:"TOP",x,y,depth,diameter:3,
  width:null,height:null,angle:null,tool:null,metadata:{},
});
const piece=(operations:CNCOperation[],overrides:Partial<Piece>={}):Piece=>({
  id:"P",code:"9598",name:"Peça",material:"BRANCO_TX",width:500,height:300,
  thickness:15.5,quantity:1,grainDirection:"none",rotationLocked:false,
  edgeBanding:{top:false,bottom:false,left:false,right:false},
  face:"TOP",origin:{file:"RHEX",line:null,jsonPath:null},operations,...overrides,
});
const read=async(ops:CNCOperation[],overrides:Partial<Piece>={})=>{
  const p=piece(ops,overrides);
  const result=buildFormat4ProfitH100Complete(defaultProject(),[p]);
  const zip=await JSZip.loadAsync(await(await format4ProfitH100Zip(result)).arrayBuffer());
  const csv=await zip.file("F4G_FUROS_3MM_OPERACOES.csv")!.async("string");
  const summary=await zip.file("F4G_FUROS_3MM_RESUMO.csv")!.async("string");
  const dxf=await zip.file("F4G_3MM_DXF_REVISAO/0001_9598.dxf")?.async("string");
  return {result,zip,csv,summary,dxf};
};
describe("F4Integrate — exportação de furos cegos e passantes Ø3 mm",()=>{
  it("cego Ø3 TOP interno com profundidade menor que a chapa sai em G81D3;0 piloto",async()=>{
    const {result,zip,csv,summary,dxf}=await read([hole("cego","BLIND_HOLE",20,30,5)]);
    expect(result.programs).toHaveLength(1);
    expect(result.programs[0]?.text).toContain("G90G81D3;0X20Y30Z-5");
    expect(result.programs[0]?.text).not.toContain("G90G81D4");
    expect(result.blocked).toHaveLength(0);
    expect(csv).toContain('"CEGO"');
    expect(csv).toContain('"GERADO_F4G_PILOTO"');
    expect(summary).toContain('"pilotBlind";"1"');
    expect(summary).toContain('"throughCncGenerated";"0"');
    expect(dxf).toContain("FURO_CEGO_3MM");
    expect(dxf).toContain("40\r\n1.5");
    expect(zip.file("F4G/9598.f4g")).not.toBeNull();
  });
  it("passante Ø3 é exportado em DXF/CSV sem receber G81 cego e sem ser omitido",async()=>{
    const original=piece([hole("pass","THROUGH_HOLE",40,50,15.5)]);
    const before=JSON.stringify(original);
    const result=buildFormat4ProfitH100Complete(defaultProject(),[original]);
    expect(JSON.stringify(original)).toBe(before);
    expect(result.programs).toHaveLength(0);
    expect(result.reviewDrafts).toHaveLength(1);
    const zip=await JSZip.loadAsync(await(await format4ProfitH100Zip(result)).arrayBuffer());
    const dxf=await zip.file("F4G_3MM_DXF_REVISAO/0001_9598.dxf")!.async("string");
    const csv=await zip.file("F4G_FUROS_3MM_OPERACOES.csv")!.async("string");
    expect(dxf).toContain("FURO_PASSANTE_3MM");
    expect(dxf).toContain("10\r\n40\r\n20\r\n50");
    expect(csv).toContain('"PASSANTE"');
    expect(csv).toContain('"PASSANTE_DECLARADO"');
    expect(csv).toContain('"REVISAO_F4INTEGRATE"');
    expect(csv).not.toContain('"GERADO_F4G_PILOTO"');
    const draft=await zip.file("F4G_REVISAO/"+result.reviewDrafts![0]!.filename)!.async("string");
    expect(draft).not.toMatch(/^\s*G90G81/m);
    expect(draft).not.toContain("G81D3;0");
    expect(zip.file("F4G/9598.f4g")).toBeNull();
  });
  it("conserva todos os furos cegos e passantes da mesma peça e suas operações originais",async()=>{
    const ops=[hole("cego","BLIND_HOLE",30,30,1),
      ...Array.from({length:4},(_,i)=>hole("pass_"+i,"THROUGH_HOLE",50+i*20,60,15.5))];
    const {result,csv,dxf,summary}=await read(ops);
    expect(result.programs).toHaveLength(0);
    expect(result.threeMmRows).toHaveLength(5);
    expect(result.threeMmRows?.filter(r=>r.kind==="PASSANTE")).toHaveLength(4);
    expect(csv).toContain('"cego"');
    expect(csv).toContain('"pass_3"');
    expect((dxf!.match(/CIRCLE/g)||[])).toHaveLength(5);
    expect(summary).toContain('"blind";"1"');
    expect(summary).toContain('"through";"4"');
    expect(summary).toContain('"pilotBlind";"0"');
  });
  it("não confunde face B, geometria fora da peça ou tipo de furo indefinido",()=>{
    const operations=[
      hole("b","THROUGH_HOLE",30,30,15.5),
      hole("outside","BLIND_HOLE",-5,30,1),
      hole("unknownType","HOLE",30,40,5),
    ];
    const p=piece(operations);
    const rows=reviewFormat4ThreeMm([p]);
    expect(rows.map(r=>r.kind)).toEqual(["PASSANTE","CEGO","TIPO_NAO_CONFIRMADO"]);
    expect(rows[1]?.geometry).toBe("CENTRO_FORA");
    expect(rows[2]?.generatedCnc).toBe("REVISAO_F4INTEGRATE");
    const dxf=generateFormat4ThreeMmDxf(rows);
    expect(dxf).toHaveLength(1);
    expect(dxf[0]?.content).toContain("FURO_TIPO_INCERTO_3MM");
    expect(format4ThreeMmSummary(rows)).toMatchObject({total:3,through:1,pilotBlind:0});
  });
  it("toolbox sem broca Ø3 não habilita G81 de cegos, mas DXF/CSV ainda são exportados",async()=>{
    const toolbox=parseFormat4ToolboxJson(JSON.stringify({
      tools:[{type:"BlindDrill",data:{
        ToolId:"BD_15",IsDrill:true,UsableDiameter:15,UsableLength:50,
        MinRPM:3000,Max_RPM:6000,PworkingRPM:4000,WorkingFeed:2000,
        Measures:[{Diameter:15,Length:50}],
      }}],
    }));
    const project=defaultProject();
    project.felderToolchain={toolbox,toolboxFilename:"tool15mm.json"};
    const r=buildFormat4ProfitH100Complete(project,[piece([hole("blind","BLIND_HOLE",30,30,2)])]);
    expect(r.programs).toHaveLength(0);
    expect(r.threeMmRows?.[0]?.generatedCnc).toBe("REVISAO_F4INTEGRATE");
    const zip=await JSZip.loadAsync(await(await format4ProfitH100Zip(r)).arrayBuffer());
    expect(zip.file("F4G_3MM_DXF_REVISAO/0001_9598.dxf")).not.toBeNull();
  });
});
