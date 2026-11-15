import {describe,expect,it} from "vitest";
import JSZip from "jszip";
import {defaultProject} from "./demo";
import {buildFormat4ProfitH100,format4ProfitH100Zip} from "./format4-f4g";
import {inspectFormat4Through3mmSample,reviewFormat4FaceAThrough3mm,compareFormat4Through3mmSample} from "./format4-through-3mm-evidence";
import type {CNCOperation,Piece} from "./types";

const hole=(id:string,depth:number,face:CNCOperation["face"]="TOP"):CNCOperation=>({
  id,pieceId:"p1",type:"THROUGH_HOLE",face,x:20,y:25,
  width:null,height:null,diameter:3,depth,angle:null,tool:null,
  metadata:{source:"rhex",rhexRawFace:face==="TOP"?"Upper":"Right"},
});
const piece=(code:string,thickness:number,ops:CNCOperation[]):Piece=>({
  id:"p1",code,name:"Teste passante",material:"BRANCO TX",width:500,height:350,
  thickness,quantity:1,grainDirection:"none",rotationLocked:false,face:"TOP",
  edgeBanding:{top:false,bottom:false,left:false,right:false},
  origin:{file:"lote.rhex",line:null,jsonPath:null},operations:ops,
});
const sample=(commands:string)=>[
  "[version]","versioninfo='1.8.6.253'","[/version]","[header]",
  "l=500","h=350","t=15,5","isinch=0","[/header]",commands,
].join("\r\n");

describe("F4Integrate: evidência de furo passante Ø3 somente face A",()=>{
 it("registra diferença declarada zero quando profundidade iguala espessura",()=>{
   const p=piece("9445",15.5,[hole("through",15.5)]);
   const snapshot=JSON.stringify(p);
   const rows=reviewFormat4FaceAThrough3mm([p]);
   expect(rows).toMatchObject([{pieceCode:"9445",thicknessMm:15.5,
     depthDeclaredMm:15.5,depthMinusThicknessMm:0,
     declaredDepthRelation:"IGUAL_ESPESSURA",status:"BLOQUEADO_PASSANTE_3MM_SEM_HOMOLOGACAO"}]);
   expect(JSON.stringify(p)).toBe(snapshot);
 });
 it("ignora furos fora da face A e Ø3 cegos no diagnóstico de passantes",()=>{
   const original=piece("a",15.5,[
     hole("top",15.5),
     {...hole("side",15.5,"unknown"),metadata:{source:"rhex",rhexRawFace:"Left"}},
     {...hole("blind",10),type:"BLIND_HOLE"},
     {...hole("other",15.5),diameter:4},
   ]);
   // A função recebe as peças filtradas pelo próprio F4Integrate.
   const result=buildFormat4ProfitH100(defaultProject(),[original]);
   expect(result.through3mmEvidence).toHaveLength(1);
   expect(result.ignoredFaceAHoles).toHaveLength(1);
   expect(result.programs).toHaveLength(0);
 });
 it("distingue profundidade maior, menor e inexistente sem definir compensação de ferramenta",()=>{
   const ops=[hole("greater",16.5),hole("less",14.5),{...hole("none",15.5),depth:null}];
   const rows=reviewFormat4FaceAThrough3mm([piece("a",15.5,ops)]);
   expect(rows.map(r=>r.declaredDepthRelation)).toEqual([
     "MAIOR_ESPESSURA","MENOR_ESPESSURA","SEM_DADOS"]);
   expect(rows.map(r=>r.depthMinusThicknessMm)).toEqual([1,-1,null]);
 });
 it("lê literal G81 da amostra sem inferir passante nem executar os comentados",()=>{
   const lines=[
     "//G90G81D3;1X1Y1Z+5F2000U0S6000",
     "G90G81D4;1X30Y30Z+5F2000U0S6000",
     "G90G81D3;1X50Y30Z-15.5+5.5F2000U0S6000",
     "G90G81D3;1X50Y50Z+5F2000U0S6000 // Comentário",
   ].join("\r\n");
   const a=inspectFormat4Through3mmSample(sample(lines),"h100_original.f4g");
   expect(a).toMatchObject({filename:"h100_original.f4g",units:"METRICO_DECLARADO",
     thicknessHeaderMm:15.5,activeG81Count:3,observedD3Count:2,approval:"NAO_HOMOLOGADO"});
   expect(a.commands.map(c=>c.modifier)).toEqual([1,1,1]);
   expect(a.commands[1]).toMatchObject({diameterMm:3,zExpression:"-15.5+5.5",
     simpleBlindZ:false,parsingStatus:"G81_LEGIVEL_SEM_PROVA_DE_PASSANTE"});
 });
 it("registra G81 malformado e cabeçalho em polegadas sem converter medidas",()=>{
   const malformed=inspectFormat4Through3mmSample(sample("G90G81D3X10Y20"),"entrada.f4g");
   expect(malformed.commands[0]).toMatchObject({parsingStatus:"G81_NAO_INTERPRETADO"});
   const inches=inspectFormat4Through3mmSample(sample("").replace("isinch=0","isinch=1"),"inches.f4g");
   expect(inches).toMatchObject({units:"POLEGADAS",thicknessHeaderMm:null});
   expect(()=>inspectFormat4Through3mmSample(sample(""),"amostra.tap")).toThrow(".f4g");
 });
 it("registra os 3 CSVs e mantém o passante bloqueado, mesmo com amostra Ø3",async()=>{
   const a=piece("9445",15.5,[hole("through",15.5)]);
   const b={...piece("10768",18.5,[hole("through-18",18.5)]),id:"p2",
     operations:[{...hole("through-18",18.5),pieceId:"p2"}]};
   const snapshot=JSON.stringify([a,b]);
   const result=buildFormat4ProfitH100(defaultProject(),[a,b]);
   const oldBlocked=JSON.stringify(result.blocked);
   expect(result.programs).toHaveLength(0);
   expect(result.blocked).toHaveLength(2);
   const zBefore=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
   const emptyEvidence=await zBefore.file("F4G_PASSANTES_3MM_AMOSTRA_ORIGINAL.csv")!.async("string");
   expect(emptyEvidence).toContain("AMOSTRA_NAO_FORNECIDA");
   result.through3mmSample=inspectFormat4Through3mmSample(sample(
     "G90G81D3;1X25Y25Z+5F2000U0S6000"),"validada_pelo_operador.f4g");
   const zAfter=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
   const measures=await zAfter.file("F4G_PASSANTES_3MM_MEDIDAS_FACE_A.csv")!.async("string");
   const summary=await zAfter.file("F4G_PASSANTES_3MM_RESUMO_DIMENSOES.csv")!.async("string");
   const evidence=await zAfter.file("F4G_PASSANTES_3MM_AMOSTRA_ORIGINAL.csv")!.async("string");
   expect(measures).toContain('"9445";"p1";"through";"BRANCO TX";"TOP";"3";"15.5";"15.5";"0";"IGUAL_ESPESSURA"');
   expect(measures).toContain('"10768";"p2";"through-18";"BRANCO TX";"TOP";"3";"18.5";"18.5";"0";"IGUAL_ESPESSURA"');
   expect(summary).toContain('"15.5";"15.5";"IGUAL_ESPESSURA";"1";"1"');
   expect(summary).toContain('"18.5";"18.5";"IGUAL_ESPESSURA";"1";"1"');
   expect(evidence).toContain('"AMOSTRA_FORNECIDA";"validada_pelo_operador.f4g"');
   expect(evidence).toContain("NAO_HOMOLOGADO");
   expect(JSON.stringify(result.blocked)).toBe(oldBlocked);
   expect(result.programs).toHaveLength(0);
   expect(JSON.stringify([a,b])).toBe(snapshot);
   expect(zAfter.file(/\.f4g$/i)).toHaveLength(0);
 });
 it("a amostra não modifica texto de programas de outras peças aptas",async()=>{
   const noHoles=piece("sem-furos",15.5,[]);
   const result=buildFormat4ProfitH100(defaultProject(),[noHoles]);
   expect(result.programs).toHaveLength(1);
   const a=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
   result.through3mmSample=inspectFormat4Through3mmSample(sample("G90G81D3;1X20Y20Z+5F2000U0S6000"),"exemplo.f4g");
   const b=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
   const name="F4G/"+result.programs[0]!.filename;
   expect(await a.file(name)!.async("string")).toBe(await b.file(name)!.async("string"));
 });
 it("confronta amostra Ø3 original por espessura sem liberar nenhuma das duas famílias",async()=>{
   const a=piece("A",15.5,[hole("through-15",15.5)]);
   const b={...piece("B",18.5,[hole("through-18",18.5)]),id:"p2",
     operations:[{...hole("through-18",18.5),pieceId:"p2"}]};
   const report=buildFormat4ProfitH100(defaultProject(),[a,b]);
   const before=JSON.stringify({programs:report.programs,blocked:report.blocked});
   const sample3=inspectFormat4Through3mmSample(sample(
     "G90G81D3;1X20Y25Z+5F2000U0S6000"),"original_15_5.f4g");
   const comparison=compareFormat4Through3mmSample(report.through3mmEvidence!,sample3);
   expect(comparison).toHaveLength(2);
   expect(comparison.map(r=>[r.thicknessMm,r.status])).toEqual([
     [15.5,"MESMA_ESPESSURA_E_D3_SEM_PROVA_DE_PASSANTE"],
     [18.5,"ESPESSURA_DIVERGENTE"],
   ]);
   expect(comparison.every(r=>r.machineStatus==="BLOQUEADO_PASSANTE_3MM_SEM_HOMOLOGACAO")).toBe(true);
   expect(compareFormat4Through3mmSample(report.through3mmEvidence!)[0]!.status).toBe("AMOSTRA_ORIGINAL_AUSENTE");
   report.through3mmSample=sample3;
   const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(report)).arrayBuffer());
   const csv=await zip.file("F4G_PASSANTES_3MM_CONFRONTO_AMOSTRA.csv")!.async("string");
   expect(csv).toContain("MESMA_ESPESSURA_E_D3_SEM_PROVA_DE_PASSANTE");
   expect(csv).toContain("ESPESSURA_DIVERGENTE");
   expect(csv).toContain("BLOQUEADO_PASSANTE_3MM_SEM_HOMOLOGACAO");
   expect(JSON.stringify({programs:report.programs,blocked:report.blocked})).toBe(before);
   expect(report.programs).toHaveLength(0);
 });
 it("recusa confronto favorável sem unidade métrica, espessura ou G81 Ø3 ativo",()=>{
   const rows=reviewFormat4FaceAThrough3mm([piece("A",15.5,[hole("a",15.5)])]);
   const metric=inspectFormat4Through3mmSample(sample(
     "G90G81D3;1X20Y25Z+5F2000U0S6000"),"original.f4g");
   expect(compareFormat4Through3mmSample(rows,{...metric,units:"POLEGADAS"})[0]!.status)
     .toBe("UNIDADES_DA_AMOSTRA_NAO_METRICAS_OU_DESCONHECIDAS");
   expect(compareFormat4Through3mmSample(rows,{...metric,thicknessHeaderMm:null})[0]!.status)
     .toBe("ESPESSURA_DA_AMOSTRA_AUSENTE");
   expect(compareFormat4Through3mmSample(rows,inspectFormat4Through3mmSample(
     sample("//G90G81D3;1X20Y25Z+5F2000U0S6000"),"comentado.f4g"))[0]!.status)
     .toBe("G81_D3_ATIVO_NAO_ENCONTRADO");
 });

});
