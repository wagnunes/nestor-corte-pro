import {describe,expect,it} from "vitest";
import JSZip from "jszip";
import {defaultProject} from "./demo";
import {buildFormat4ProfitH100Complete,format4ProfitH100Zip} from "./format4-f4g";
import {prepareFormat4Through3mmPilots,format4Through3mmPilotCsv,
 type Format4Through3mmPilotSetup} from "./format4-through-3mm-pilot";
import type {Piece,CNCOperation} from "./types";

const op=(i:number,pieceId="p"):CNCOperation=>({
  id:"through-"+i,pieceId,type:"THROUGH_HOLE",face:"TOP",
  x:20+i*4,y:40,diameter:3,depth:15.5,
  width:null,height:null,angle:null,tool:null,metadata:{},
});
const piece=(code="9598",ops:CNCOperation[]=[op(1)]):Piece=>({
  id:"p",code,name:"Piece "+code,width:734.5,height:590,thickness:15.5,
  material:"BRANCO_TX",quantity:1,grainDirection:"none",rotationLocked:false,
  face:"TOP",edgeBanding:{top:false,bottom:false,left:false,right:false},
  origin:{file:"test",line:1,jsonPath:null},operations:ops,
});
const params:Format4Through3mmPilotSetup={
  toolId:"TD_3",position:"V104",usableLengthMm:25,lanceLengthMm:5,
  extraDepthMm:5,workingRpm:6000,workingFeedMmMin:2000,g81Modifier:0,
  topSurfaceZConfirmed:true,g81ForThroughConfirmed:true,
};
describe("F4Integrate passantes Ø3: perfil configurado somente para simulação",()=>{
  it("sem UL/LL/avanço/Z e seleção não gera nenhuma linha G81 passante",async()=>{
    const r=buildFormat4ProfitH100Complete(defaultProject(),[piece()]);
    const zip=await JSZip.loadAsync(await(await format4ProfitH100Zip(r)).arrayBuffer());
    expect(r.programs).toHaveLength(0);
    expect(zip.file("F4G/9598.f4g")).toBeNull();
    expect(zip.file(/F4G_PASSANTES_3MM_SIMULACAO\/SIM_/)).toHaveLength(0);
    const summary=await zip.file("F4G_PASSANTES_3MM_RESUMO_PILOTO.csv")!.async("string");
    expect(summary).toContain('"pendentes_para_simulacao";"1"');
    expect(summary).toContain('"programas_liberados_para_producao";"0"');
  });
  it("prepara Z físico calculado a partir da espessura + ultrapassagem explícita; sem conversão para cego",async()=>{
    const p=piece("9598",[op(1),op(2),op(3),op(4)]);
    const before=JSON.stringify(p);
    const r=buildFormat4ProfitH100Complete(defaultProject(),[p]);
    r.through3mmPilotSetup={...params};
    expect(JSON.stringify(p)).toBe(before);
    const zip=await JSZip.loadAsync(await(await format4ProfitH100Zip(r)).arrayBuffer());
    const path="F4G_PASSANTES_3MM_SIMULACAO/SIM_PASSANTE_3MM_0001_9598.f4g";
    const pilot=await zip.file(path)!.async("string");
    expect(pilot).toContain("l=734.5\r\nh=590\r\nt=15.5");
    expect(pilot).toContain('G107P"TemplateDivinize"X(734.5/2)Y(590/2)');
    expect(pilot).toContain("G90G81D3;0X24Y40Z-20.5F2000U0S6000");
    expect((pilot.match(/G90G81D3;0/g)??[])).toHaveLength(4);
    expect(pilot).not.toContain("G90G81D4");
    expect(pilot).not.toMatch(/^M21G241/m);
    expect(r.programs).toHaveLength(0);
    expect(zip.file("F4G/9598.f4g")).toBeNull();
    const csv=await zip.file("F4G_PASSANTES_3MM_CONFIGURACAO_PILOTO.csv")!.async("string");
    expect(csv).toContain('"CANDIDATO_SIMULACAO"');
    expect(csv).toContain('"-20.5"');
    const sum=await zip.file("F4G_PASSANTES_3MM_RESUMO_PILOTO.csv")!.async("string");
    expect(sum).toContain('"candidatos_para_simulacao";"4"');
    expect(sum).toContain('"f4g_pilotos_isolados";"1"');
    expect(sum).toContain('"programas_liberados_para_producao";"0"');
  });
  it("não infere LL de TD_4: rejeita UL insuficiente, ponta maior que ultrapassagem e outras posições",()=>{
    const p=piece();
    const project=buildFormat4ProfitH100Complete(defaultProject(),[p]);
    const rows=project.threeMmRows!;
    for(const override of [
      {usableLengthMm:20},{lanceLengthMm:6},{extraDepthMm:4},
      {toolId:"TD_4"},{position:"V105"},{workingRpm:null},
      {workingFeedMmMin:null},
    ]){
      const result=prepareFormat4Through3mmPilots(rows,{...params,...override});
      expect(result.programs).toHaveLength(0);
      expect(result.rows[0]?.status).toBe("REVISAO_FERRAMENTA_OU_Z");
    }
  });
  it("sem confirmação do referencial TOP ou G81 não gera programa piloto",()=>{
    const rows=buildFormat4ProfitH100Complete(defaultProject(),[piece()]).threeMmRows!;
    for(const override of [
      {topSurfaceZConfirmed:false},{g81ForThroughConfirmed:false},
      {g81Modifier:null},{g81Modifier:1},
    ]){
      const result=prepareFormat4Through3mmPilots(rows,{...params,...override});
      expect(result.programs).toHaveLength(0);
      expect(result.rows[0]?.status).toBe("REVISAO_CICLO_G81");
    }
  });
  it("nunca gera G81 passante para face B, centro fora ou profundidade diferente da espessura",()=>{
    for(const overrides of [
      {face:"BOTTOM" as const},{x:0},{depth:15},{depth:17},{angle:90},
    ]){
      const test=piece("9598",[{...op(1),...overrides}]);
      const rows=buildFormat4ProfitH100Complete(defaultProject(),[test]).threeMmRows??[];
      const result=prepareFormat4Through3mmPilots(rows,params);
      expect(result.programs).toHaveLength(0);
    }
  });
  it("98 passantes em 29 peças: gera apenas 29 pilotos isolados e nenhum F4G principal",()=>{
    const parts=Array.from({length:29},(_,index)=>{
      const q=index<11?4:3; // 11*4 +18*3=98
      return {...piece(String(9600+index),
        Array.from({length:q},(_,i)=>op(i,index+""))),id:index+""};
    });
    const r=buildFormat4ProfitH100Complete(defaultProject(),parts);
    expect(r.threeMmRows?.filter(x=>x.kind==="PASSANTE")).toHaveLength(98);
    expect(r.programs).toHaveLength(0);
    const pilot=prepareFormat4Through3mmPilots(r.threeMmRows??[],params);
    expect(pilot.programs).toHaveLength(29);
    expect(pilot.rows.filter(x=>x.status==="CANDIDATO_SIMULACAO")).toHaveLength(98);
    const csv=format4Through3mmPilotCsv(pilot);
    expect(csv).toContain('"CANDIDATO_SIMULACAO"');
  });
});
