import {describe,expect,it} from "vitest";
import JSZip from "jszip";
import {defaultProject} from "./demo";
import type {CNCOperation,Piece} from "./types";
import {buildFormat4ProfitH100Complete,format4ProfitH100Zip} from "./format4-f4g";
import {buildFormat4ThroughEditorDrafts,format4ThroughEditorManifestCsv} from "./format4-through-editor";

const pass=(id:string,diameter:number|null,face:CNCOperation["face"]="TOP"):CNCOperation=>({
  id,pieceId:"p",type:"THROUGH_HOLE",face,x:55.125,y:61.375,
  diameter,depth:15.5,width:null,height:null,angle:null,tool:null,metadata:{},
});
const piece=(operations:CNCOperation[],patch:Partial<Piece>={}):Piece=>({
  id:"p",code:"AB_001",name:"MDF",material:"BRANCO",
  width:500,height:300,thickness:15.5,quantity:1,
  grainDirection:"none",rotationLocked:false,face:"TOP",
  edgeBanding:{top:false,bottom:false,left:false,right:false},
  origin:{file:"original.rhex",line:null,jsonPath:null},operations,...patch,
});
const zipped=async (pieces:Piece[])=>{
  const result=buildFormat4ProfitH100Complete(defaultProject(),pieces);
  const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
  return {result,zip};
};

describe("F4Integrate: todos os passantes editáveis sem homologação no ZIP GitHub",()=>{
  it("inclui TODOS os diâmetros e faces no mesmo arquivo de edição sem movimentos ativos",()=>{
    const faces=["TOP","BOTTOM","unknown","TOP","BOTTOM"] as const;
    const ops=[3,4,5,8,35].map((d,i)=>pass("f"+i,d,faces[i]));
    const original=piece(ops);
    const before=JSON.stringify(original);
    const drafts=buildFormat4ThroughEditorDrafts([original]);
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({
      filename:"PASSANTES_EDICAO_0001_AB_001.f4g",
      kind:"F4G_EDITOR_SEM_USINAGEM",operationCount:5,
    });
    const f4g=drafts[0]!.content;
    for(const d of [3,4,5,8,35])expect(f4g).toContain("DIAMETRO_MM="+d);
    for(const face of ["TOP","BOTTOM","unknown"])expect(f4g).toContain("FACE="+face);
    expect(f4g).toContain("X_ORIGINAL_MM=55.125");
    expect(f4g).toContain("Y_ORIGINAL_MM=61.375");
    expect(f4g).toMatch(/\[header\][\s\S]*l=500[\s\S]*h=300[\s\S]*t=15\.5/);
    expect(f4g).not.toMatch(/^(?:M\d+)?G(?:81|231|241|100|210)\b/m);
    expect(f4g).not.toMatch(/^G90G81/m);
    expect(JSON.stringify(original)).toBe(before);
  });
  it("mantém a face LEFT declarada sem converter em TOP",()=>{
    const lateral={...pass("lateral",5),face:"LEFT"} as unknown as CNCOperation;
    const p=piece([lateral]);
    const f4g=buildFormat4ThroughEditorDrafts([p])[0]!.content;
    expect(f4g).toContain("FACE=LEFT");
    expect(f4g).not.toContain("FACE=TOP");
    expect(f4g).toContain("DIAMETRO_MM=5");
  });
  it("não inventa geometria quando espessura ou dimensões estão ausentes",()=>{
    const p=piece([pass("sem-medida",3,"unknown")],{thickness:null});
    const drafts=buildFormat4ThroughEditorDrafts([p]);
    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.kind).toBe("TEXTO_SEM_DIMENSOES");
    expect(drafts[0]?.filename).toMatch(/\.txt$/);
    expect(drafts[0]?.content).toContain("ESPESSURA_MM=NAO INFORMADO");
    expect(drafts[0]?.content).toContain("FACE=unknown");
  });
  it("não cria rascunho desnecessário para lote sem passantes",()=>{
    expect(buildFormat4ThroughEditorDrafts([piece([])])).toEqual([]);
    expect(format4ThroughEditorManifestCsv([])).toContain("indice_peca;codigo;arquivo");
    expect(format4ThroughEditorManifestCsv([]).split("\r\n")).toHaveLength(1);
  });
  it("gera um rascunho por peça independentemente de bloqueios em outras usinagens",async()=>{
    const p1=piece([pass("furo",3),{
      ...pass("canal",4),type:"CHANNEL",width:120,height:5,depth:3,
    }]);
    const p2=piece([pass("outro",35,"BOTTOM"),{
      ...pass("canal2",4),type:"CHANNEL",width:120,height:5,depth:3,
    }],{id:"p2",code:"SEGUNDA"});
    const {result,zip}=await zipped([p1,p2]);
    expect(result.programs).toHaveLength(0);
    expect(result.blocked.length).toBeGreaterThan(0);
    expect(zip.file(/^F4G\/.*\.f4g$/)).toHaveLength(0);
    const editor=zip.file(/^F4G_PASSANTES_TODOS_EDICAO\/.*\.f4g$/);
    expect(editor).toHaveLength(2);
    expect((await editor[0]!.async("string"))).toContain("FURO_1");
    expect((await editor[1]!.async("string"))).toContain("FACE=BOTTOM");
    const manifest=await zip.file("F4G_PASSANTES_TODOS_EDICAO/MANIFESTO.csv")!.async("string");
    expect(manifest).toContain('"LIBERADO_PARA_EDICAO_SEM_HOMOLOGACAO"');
    expect(manifest).toContain('"NAO_LIBERADO_PARA_EXECUCAO"');
    expect(zip.file("F4G_PASSANTES_TODOS_MODO_LIVRE.csv")).not.toBeNull();
    expect(zip.file("F4G_PASSANTES_TODOS_RESUMO.csv")).not.toBeNull();
  });
  it("mantém o F4G CNC e a XLSX apenas para operações já admitidas",async()=>{
    const inputs=[piece([{...pass("furocego",5),type:"BLIND_HOLE",depth:5}],{code:"CEGO"}),
      piece([pass("passante",8,"BOTTOM")],{id:"p2",code:"PASSANTE"})];
    const before=JSON.stringify(inputs);
    const {result,zip}=await zipped(inputs);
    expect(result.programs).toHaveLength(2);
    const operational=zip.file(/^F4G\/.*\.f4g$/);
    expect(operational).toHaveLength(2);
    const contents=await Promise.all(operational.map(p=>p.async("string")));
    expect(contents.join("\n")).toContain("G90G81D5;0");
    expect(contents.join("\n")).not.toContain("G90G81D8;");
    const editor=zip.file(/^F4G_PASSANTES_TODOS_EDICAO\/.*\.f4g$/);
    expect(editor).toHaveLength(1);
    expect(await editor[0]!.async("string")).toContain("DIAMETRO_MM=8");
    expect(zip.file("F4G/Lista de pecas Felder.xlsx")).not.toBeNull();
    expect(JSON.stringify(inputs)).toBe(before);
  });
});
