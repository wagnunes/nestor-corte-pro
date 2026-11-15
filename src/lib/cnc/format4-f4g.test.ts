import { describe, expect, it } from "vitest";
import { defaultProject } from "./demo";
import { buildFormat4ProfitH100, format4ContourW, format4ProfitH100Zip } from "./format4-f4g";
import JSZip from "jszip";
import { readFileSync } from "node:fs";
import { parseF4g } from "./f4g-import";
import type { Piece } from "./types";
const piece = (overrides: Partial<Piece> = {}): Piece => ({
 id:"id1",code:"1454752A",name:"Peça",material:"MDF",thickness:15,width:645.8,height:39.47,
 quantity:1,grainDirection:"none",rotationLocked:false,
 edgeBanding:{top:false,bottom:false,left:false,right:false},
 face:"TOP",origin:{file:"test",line:1,jsonPath:null},operations:[],...overrides,
});
describe("F4G FORMAT-4 piloto",()=>{
 it("reproduz o cabeçalho dimensional e o template da amostra",()=>{
  const r=buildFormat4ProfitH100(defaultProject(),[piece()]);
  expect(r.blocked).toHaveLength(0);
  expect(r.programs[0]?.text).toContain("l=645.8\r\nh=39.47\r\nt=15");
  expect(r.programs[0]?.text).toContain('G107P"TemplateDivinize"X(645.8/2)Y(39.47/2)');
  expect(r.programs[0]?.filename).toBe("1454752A.f4g");
 });
 it("não inventa conversão de canal ou furo sem profundidade",()=>{
  const r=buildFormat4ProfitH100(defaultProject(),[piece({operations:[{
    id:"c1",pieceId:"id1",type:"CHANNEL",x:10,y:10,width:100,height:5,
    diameter:null,depth:4,angle:null,face:"TOP",tool:null,metadata:{}
  }]})]);
  expect(r.programs).toHaveLength(0);
  expect(r.blocked).toHaveLength(1);
 });
 it("aplica W13 somente às peças estreitas de 15 mm",()=>{
  const r=buildFormat4ProfitH100(defaultProject(),[piece()]);
  expect(format4ContourW(645.8,39.47,15)).toBe("W13");
  expect(r.programs[0]?.text).toContain("K1V1W13S0B1");
 });
 it("aplica W16 a réguas de 18 mm, independentemente da orientação",()=>{
  expect(format4ContourW(2402,50,18)).toBe("W16");
  expect(format4ContourW(50,2402,18)).toBe("W16");
 });
 it("documenta dimensões das réguas sem W, mas não gera F4G não homologado",async()=>{
  const p=piece({code:"W_TEST",width:965.5,height:45,thickness:12});
  const result=buildFormat4ProfitH100(defaultProject(),[p]);
  expect(result.programs).toHaveLength(0);
  expect(result.blocked[0]?.reason).toContain("W não mapeado");
  expect(result.contourWFindings).toEqual([{
    code:"W_TEST",lengthMm:965.5,widthMm:45,thicknessMm:12,minSideMm:45,
  }]);
  const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
  const csv=await zip.file("F4G_CONTORNO_W_PENDENCIAS.csv")!.async("string");
  expect(csv).toContain('"W_TEST";"965.5";"45";"12";"45";"W_NAO_MAPEADO"');
 });
 it("omite W nos painéis com lado menor acima de 70 mm",()=>{
  const r=buildFormat4ProfitH100(defaultProject(),[piece({width:745,height:395.5})]);
  expect(r.programs[0]?.text).toContain("K1V1S0B1");
  expect(r.programs[0]?.text).not.toContain("W13S0B1");
  expect(r.programs[0]?.text).not.toContain("W16S0B1");
 });
 it("bloqueia contornos de réguas em espessuras sem regra de referência",()=>{
  const r=buildFormat4ProfitH100(defaultProject(),[piece({thickness:6,width:40,height:900})]);
  expect(r.programs).toHaveLength(0);
  expect(r.blocked[0]?.reason).toContain("W não mapeado");
 });
 it("gera G81 ;0 para furos cegos verticais válidos",()=>{
  const r=buildFormat4ProfitH100(defaultProject(),[piece({operations:[{
    id:"f1",pieceId:"id1",type:"BLIND_HOLE",face:"TOP",x:7,y:7,
    diameter:5,depth:3,width:null,height:null,angle:null,tool:null,metadata:{}
  }]})]);
  expect(r.blocked).toHaveLength(0);
  expect(r.programs[0]?.text).toContain("G90G81D5;0X7Y7Z-3F2000U0S6000");
 });
 it("bloqueia furo passante que exige sintaxe diferente da furação cega",()=>{
  const r=buildFormat4ProfitH100(defaultProject(),[piece({operations:[{
    id:"f2",pieceId:"id1",type:"THROUGH_HOLE",face:"TOP",x:7,y:7,
    diameter:4,depth:15.3,width:null,height:null,angle:null,tool:null,metadata:{}
  }]})]);
  expect(r.programs).toHaveLength(0);
  expect(r.blocked).toHaveLength(1);
 });
 it("bloqueia contorno em L para não usinar seu retângulo envolvente",()=>{
  const r=buildFormat4ProfitH100(defaultProject(),[piece({width:200,height:200,contour:[
    {x:0,y:0},{x:200,y:0},{x:200,y:60},{x:60,y:60},{x:60,y:200},{x:0,y:200}
  ]})]);
  expect(r.programs).toHaveLength(0);
  expect(r.blocked[0]?.reason).toContain("Contorno irregular");
 });
 it("aceita contorno retangular explícito",()=>{
  const r=buildFormat4ProfitH100(defaultProject(),[piece({width:200,height:200,contour:[
    {x:0,y:0},{x:200,y:0},{x:200,y:200},{x:0,y:200}
  ]})]);
  expect(r.blocked).toHaveLength(0);
  expect(r.programs).toHaveLength(1);
 });
 it("inclui XLSX no mesmo diretório dos F4G e liga ProgramName à peça",async()=>{
  const project=defaultProject();
  project.name="Suite 4"; project.client="Cliente de teste";
  const p=piece({quantity:2,module:{number:"17",description:"Gaveta"},name:"Contra frente",
    felderLabelProject:"232797-Suite 4"});
  const result=buildFormat4ProfitH100(project,[p]);
  const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
  const path="F4G/Lista de pecas Felder.xlsx";
  expect(zip.file(path)).not.toBeNull();
  expect(zip.file("F4G/1454752A.f4g")).not.toBeNull();
  const XLSX=await import("xlsx");
  const bytes=await zip.file(path)!.async("uint8array");
  const book=XLSX.read(bytes,{type:"array"});
  const sheet=book.Sheets[book.SheetNames[0]!]!;
  const rows=XLSX.utils.sheet_to_json<Record<string,string|number>>(sheet);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    Material:"MDF",ProgramName:"1454752A.f4g",Mirror:0,Quantity:2,OptQuantity:0,
    Angle:2,Length:645.8,Width:39.47,
    LabelInfo1:'projeto="232797-Suite 4"',
    LabelInfo2:'cliente="Cliente de teste"',
    LabelInfo8:'mod="17 - Gaveta"',
    LabelInfo9:'programaa="1454752A"',
    LabelInfo10:'programab=""',
  });
  expect(result.programs[0]?.text).toContain('{id}=("1454752A");');
 });
 it("preserva Angle e dados extras da XLSX original no reexport",async()=>{
  const imported=piece({
    felderSheetAngle:1,
    felderSheetLabels:{
      chapa:"MDF Referencia 15.5mm",
      obs:"1 comp com furos",
      imagema:"\\\\servidor\\imagens\\peca.png",
    },
  });
  const result=buildFormat4ProfitH100(defaultProject(),[imported]);
  const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
  const XLSX=await import("xlsx");
  const bytes=await zip.file("F4G/Lista de pecas Felder.xlsx")!.async("uint8array");
  const book=XLSX.read(bytes,{type:"array"});
  const rows=XLSX.utils.sheet_to_json<Record<string,string|number>>(book.Sheets[book.SheetNames[0]!]!);
  expect(rows[0]?.['Angle']).toBe(1);
  expect(rows[0]?.['LabelInfo6']).toBe('chapa="MDF Referencia 15.5mm"');
  expect(rows[0]?.['LabelInfo7']).toBe('obs="1 comp com furos"');
 });
 it("sincroniza a identificação vista no F4Integrate com cada linha XLSX",async()=>{
  const project=defaultProject();
  project.name="2_COZINHA";
  project.client="JULIO";
  const p=piece({
    code:"6078",id:"uuid-6078",name:"H_PTA_INF_NORMAL_ESQ",
    width:795,height:360.5,thickness:18,
    felderLabelProject:"1_GOURMET",
    felderSheetLabels:{
      projeto:"1_GOURMET",cliente:"JULIO",peca:"H_PTA_INF_NORMAL_ESQ",
      chapa:"NEBLINA_18MM",obs:"",mod:"5269",
    },
    module:{number:"5269",description:null},
    material:"NEBLINA_18MM",
  });
  const result=buildFormat4ProfitH100(project,[p]);
  expect(result.blocked).toEqual([]);
  const program=result.programs[0]!;
  expect(program.filename).toBe("6078.f4g");
  for (const [key,value] of Object.entries({
    projeto:"1_GOURMET",cliente:"JULIO",id:"6078",
    peca:"H_PTA_INF_NORMAL_ESQ",chapa:"NEBLINA_18MM",
    mod:"5269",programaa:"6078",
  })) {
    expect(program.text).toContain(`{${key}}=("${value}");`);
  }
  expect(program.text).toContain('{dimensao}=("795x360.5x18");');
  const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
  const XLSX=await import("xlsx");
  const bytes=await zip.file("F4G/Lista de pecas Felder.xlsx")!.async("uint8array");
  const workbook=XLSX.read(bytes,{type:"array"});
  const row=XLSX.utils.sheet_to_json<Record<string,string|number>>(
    workbook.Sheets[workbook.SheetNames[0]!]!
  )[0]!;
  expect(row).toMatchObject({
    Material:"NEBLINA_18MM",ProgramName:"6078.f4g",
    Length:795,Width:360.5,Angle:2,
    LabelInfo1:'projeto="1_GOURMET"',
    LabelInfo2:'cliente="JULIO"',
    LabelInfo3:'id="6078"',
    LabelInfo4:'peca="H_PTA_INF_NORMAL_ESQ"',
    LabelInfo5:'dimensao="795x360.5x18"',
    LabelInfo6:'chapa="NEBLINA_18MM"',
    LabelInfo8:'mod="5269"',
  });
 });
 it("gera XLSX com cabeçalho mesmo se nenhuma peça passar na validação",async()=>{
  const result=buildFormat4ProfitH100(defaultProject(),[piece({width:0})]);
  const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
  const XLSX=await import("xlsx");
  const data=await zip.file("F4G/Lista de pecas Felder.xlsx")!.async("uint8array");
  const wb=XLSX.read(data,{type:"array"});
  const rows=XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]!]!,{header:1});
  expect(rows).toHaveLength(1);
  expect(rows[0]).toContain("ProgramName");
 });
 it("adiciona manifesto CSV ao ZIP de validação do F4Integrate",async()=>{
  const r=buildFormat4ProfitH100(defaultProject(),[piece()]);
  const z=await JSZip.loadAsync(await (await format4ProfitH100Zip(r)).arrayBuffer());
  expect(z.file("F4G_MANIFESTO.csv")).not.toBeNull();
  expect(await z.file("F4G_MANIFESTO.csv")!.async("string")).toContain("GERADO");
 });
  it("preserva G231 U1 do Gabster apenas se peça e canal não foram alterados",()=>{
    const source=readFileSync(new URL("./__fixtures__/219567.f4g",import.meta.url),"utf8");
    const imported=parseF4g(source,"219567.f4g").piece;
    const channel=imported.operations.find(op=>op.type==="CHANNEL")!;
    const original={...imported,material:"MDF",operations:[channel]};
    const exported=buildFormat4ProfitH100(defaultProject(),[original]);
    expect(exported.blocked).toEqual([]);
    expect(exported.programs[0]?.text).toContain("G90G231T1004X-3Y296Z-8U1K457P7R3O0W1S0;20");
    expect(buildFormat4ProfitH100(defaultProject(),[{...original,width:452}]).programs).toHaveLength(0);
    expect(buildFormat4ProfitH100(defaultProject(),[{...original,operations:[{...channel,depth:7}]}]).programs).toHaveLength(0);
  });
  it("não recria G100/G210 sem mapeamento para operações individuais",()=>{
    const source=readFileSync(new URL("./__fixtures__/210758.f4g",import.meta.url),"utf8");
    const imported=parseF4g(source,"210758.f4g").piece;
    const pocket=imported.operations.find(op=>op.type==="POCKET")!;
    const exported=buildFormat4ProfitH100(defaultProject(),[{...imported,operations:[pocket]}]);
    expect(exported.programs).toHaveLength(0);
    expect(exported.blocked[0]?.reason).toContain("POCKET");
  });
  it("relata Angle original versus inferido e bloqueia Angle original desconhecido",async()=>{
    const original=piece({code:"A1",felderSheetAngle:1});
    const provisional=piece({code:"A2",id:"id2",felderSheetAngle:null,grainDirection:"unknown"});
    const r=buildFormat4ProfitH100(defaultProject(),[original,provisional]);
    expect(r.programs.map(p=>p.angleOrigin)).toEqual(["FELDER_XLSX","PROVISIONAL"]);
    expect(r.programs.map(p=>p.sheetRow[5])).toEqual([1,2]);
    expect(r.programs[1]?.warnings.some(w=>w.includes("ANGLE_PROVISIONAL"))).toBe(true);
    const z=await JSZip.loadAsync(await (await format4ProfitH100Zip(r)).arrayBuffer());
    const csv=await z.file("F4G_VERIFICACAO_ORIENTACAO.csv")!.async("string");
    expect(csv).toContain("FELDER_XLSX");
    expect(csv).toContain("REVISAR_ANTES_DA_PRODUCAO");
    const invalid=buildFormat4ProfitH100(defaultProject(),[piece({felderSheetAngle:3})]);
    expect(invalid.programs).toHaveLength(0);
    expect(invalid.blocked[0]?.reason).toContain("Angle original");
  });

});
