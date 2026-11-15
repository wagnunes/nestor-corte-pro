import {describe,expect,it} from "vitest";
import JSZip from "jszip";
import {defaultProject} from "./demo";
import {buildFormat4ProfitH100Complete,format4ProfitH100Zip} from "./format4-f4g";
import type {Piece,CNCOperation} from "./types";

const hole=(pieceId:string,id:string,type:CNCOperation["type"],x=50,
  diameter=3,depth=5,face:CNCOperation["face"]="TOP"):CNCOperation=>({
    id,pieceId,type,face,x,y:50,width:null,height:null,diameter,depth,
    angle:null,tool:null,metadata:{},
  });
const mk=(code:string,index:number,ops:CNCOperation[]=[],
  patch:Partial<Piece>={}):Piece=>({
    code,id:"pid-"+index,name:"Peça "+code,material:"MDF",
    width:500,height:300,thickness:18.5,quantity:1,
    grainDirection:"none",rotationLocked:false,
    edgeBanding:{top:false,bottom:false,left:false,right:false},face:"TOP",
    origin:{file:"dados.rhex",line:index,jsonPath:null},
    operations:ops,...patch,
  });
const get=async(result:ReturnType<typeof buildFormat4ProfitH100Complete>)=>
  JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());

describe("F4Integrate: exportação integral para homologação no software Felder",()=>{
  it("exporta cada peça: CNC comprovado ou rascunho F4G sem usinagem ativa",async()=>{
    const pieces=[
      mk("OK",0,[hole("pid-0","f","BLIND_HOLE",80,5,4)]),
      mk("PASSANTE3",1,[hole("pid-1","t","THROUGH_HOLE",100,3,18.5)]),
      mk("PARCIAL15",2,[hole("pid-2","f15","BLIND_HOLE",2,15,13)]),
      mk("CANAL",3,[{...hole("pid-3","c","CHANNEL"),width:120,height:4,depth:5,
        diameter:null,metadata:{}}]),
      mk("CONTORNO_L",4,[],{contour:[
        {x:0,y:0},{x:500,y:0},{x:500,y:100},{x:100,y:100},
        {x:100,y:300},{x:0,y:300}]}),
    ];
    const original=JSON.stringify(pieces);
    const r=buildFormat4ProfitH100Complete(defaultProject(),pieces);
    expect(JSON.stringify(pieces)).toBe(original);
    expect(r.inputPieceCount).toBe(5);
    expect(r.programs).toHaveLength(2);
    expect(r.reviewDrafts).toHaveLength(3);
    expect(r.programs.length+r.reviewDrafts!.length).toBe(pieces.length);
    const zip=await get(r);
    const paths=Object.keys(zip.files).filter(n=>!n.endsWith("/"));
    expect(paths.filter(n=>/^F4G_REVISAO\/.*\.f4g$/.test(n))).toHaveLength(3);
    expect(paths.filter(n=>/^F4G\/.*\.f4g$/.test(n))).toHaveLength(2);
    for(const draft of r.reviewDrafts!){
      const text=await zip.file("F4G_REVISAO/"+draft.filename)!.async("string");
      expect(text).toContain("NAO CONTEM COMANDOS DE USINAGEM ATIVOS");
      expect(text).toContain("G107P");
      expect(text).not.toMatch(/(?:^|\n)\s*(?:M\d+G241|G90G81|G90G231|G100|G210)/);
      expect(text).toContain("OPERAÇÕES DECLARADAS");
    }
    const main=await zip.file("F4G/OK.f4g")!.async("string");
    expect(main).toContain("G90G81D5;0X80Y50Z-4");
    const border=await zip.file("F4G/PARCIAL15.f4g")!.async("string");
    expect(border).toContain("G90G81D15;0X2Y50Z-13F2000U0S4000");
    expect(r.programs.find(p=>p.filename==="PARCIAL15.f4g")?.warnings)
      .toEqual(expect.arrayContaining([expect.stringContaining("FURO Ø15 PARCIAL GERADO EM PILOTO")]));
    const readme=await zip.file("F4G_REVISAO/LEIA_ANTES_DE_IMPORTAR.txt")!.async("string");
    expect(readme).toContain("NAO");
  });
  it("gera planilha independente para F4G de revisão com vínculo 1:1",async()=>{
    const pieces=[mk("OK",0),mk("PENDENTE",1,[hole("pid-1","x","THROUGH_HOLE",60,3,18.5)])];
    const r=buildFormat4ProfitH100Complete(defaultProject(),pieces);
    const zip=await get(r);
    const file=zip.file("F4G_REVISAO/Lista de pecas Felder - REVISAO.xlsx");
    expect(file).not.toBeNull();
    const XLSX=await import("xlsx");
    const wb=XLSX.read(await file!.async("uint8array"),{type:"array"});
    const rows=XLSX.utils.sheet_to_json<Record<string,string|number>>(wb.Sheets[wb.SheetNames[0]!]!);
    expect(rows).toHaveLength(1);
    const draft=r.reviewDrafts![0]!;
    expect(rows[0]?.["ProgramName"]).toBe(draft.filename);
    expect(rows[0]?.["Angle"]).toBe(2);
    expect(rows[0]?.["Length"]).toBe(500);
    expect(rows[0]?.["Width"]).toBe(300);
    expect(rows[0]?.["LabelInfo9"]).toBe('programaa="'+draft.filename.replace(/\.f4g$/,"")+'"');
  });
  it("preserva TODOS os furos, até BOTTOM e lateral, no CSV sem gerar usinagem indevida",async()=>{
    const p=mk("MULTIFACES",0,[
      hole("pid-0","faceA","BLIND_HOLE",50,5,4,"TOP"),
      hole("pid-0","faceB","BLIND_HOLE",70,5,4,"BOTTOM"),
      {...hole("pid-0","raw","THROUGH_HOLE",90,3,18.5),
        metadata:{format4RawCommand:"G90G81D3;0X90Y50Z-18.5U0"}},
    ]);
    const r=buildFormat4ProfitH100Complete(defaultProject(),[p]);
    const zip=await get(r);
    const csv=await zip.file("F4G_TODAS_OPERACOES_REVISAO.csv")!.async("string");
    expect(csv).toContain('"faceA"');
    expect(csv).toContain('"faceB"');
    expect(csv).toContain('"BOTTOM"');
    expect(csv).toContain('"raw"');
    expect(csv).toContain('G90G81D3;0X90Y50Z-18.5U0');
    const draft=await zip.file("F4G_REVISAO/"+r.reviewDrafts![0]!.filename)!.async("string");
    expect(draft).not.toContain('G90G81D3;0X90Y50Z-18.5U0');
  });
  it("dimensões ausentes viram documento de revisão, nunca F4G com dimensões falsas",async()=>{
    const p=mk("SEM_MEDIDAS",0,[hole("pid-0","f","BLIND_HOLE")],{width:null});
    const r=buildFormat4ProfitH100Complete(defaultProject(),[p]);
    expect(r.programs).toHaveLength(0);
    expect(r.reviewDrafts![0]).toMatchObject({kind:"TEXT_REVIEW_ONLY",sheetRow:null});
    const zip=await get(r);
    expect(zip.file("F4G_REVISAO/"+r.reviewDrafts![0]!.filename)).not.toBeNull();
    expect(Object.keys(zip.files).filter(p=>/^F4G_REVISAO\/.*\.f4g$/.test(p))).toHaveLength(0);
    const XLSX=await import("xlsx");
    const workbook=XLSX.read(await zip.file(
      "F4G_REVISAO/Lista de pecas Felder - REVISAO.xlsx")!.async("uint8array"),{type:"array"});
    const rows=XLSX.utils.sheet_to_json<Record<string,unknown>>(
      workbook.Sheets[workbook.SheetNames[0]!]!);
    expect(rows).toHaveLength(0);
  });
  it("códigos e IDs duplicados não ocasionam perda nem sobrescrita de arquivos",async()=>{
    const pieces=Array.from({length:4},(_,i)=>
      mk("MESMO",i,[hole("pid-"+i,"pass"+i,"THROUGH_HOLE",80,3,18.5)],
        {id:"id-repetido"}));
    const r=buildFormat4ProfitH100Complete(defaultProject(),pieces);
    expect(r.reviewDrafts).toHaveLength(4);
    expect(new Set(r.reviewDrafts!.map(x=>x.filename)).size).toBe(4);
    const zip=await get(r);
    expect(Object.keys(zip.files).filter(x=>/^F4G_REVISAO\/.*\.f4g$/.test(x))).toHaveLength(4);
  });
  it("mantém a exportação clássica e o ZIP anterior sem rascunhos para clientes legados",async()=>{
    const {buildFormat4ProfitH100}=await import("./format4-f4g");
    const r=buildFormat4ProfitH100(defaultProject(),[mk("OK",0)]);
    expect(r.reviewDrafts).toBeUndefined();
    expect((await get(r)).file("F4G_REVISAO/Lista de pecas Felder - REVISAO.xlsx")).toBeNull();
  });
});
