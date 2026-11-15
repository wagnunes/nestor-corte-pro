/**
 * Arquivos de revisão F4Integrate para toda peça impedida de gerar CNC completo.
 * O rascunho .f4g contém APENAS cabeçalho, rótulos, template e comentários.
 * Nunca possui G81/G231/G241/G100/G210/T ou movimento CNC executável.
 * Operações não suportadas são transferidas integralmente ao CSV de pendências.
 */
import type {Piece,Project,CNCOperation} from "./types";
import {format4XlsxDimensionMode,format4XlsxDimensions} from "./format4-dimensions";
import {explainF4gOperation} from "./format4-operation-proof";

export interface Format4ReviewDraft {
  pieceId:string;
  pieceCode:string;
  sourceIndex:number;
  filename:string;
  kind:"F4G_REVIEW_ONLY"|"TEXT_REVIEW_ONLY";
  content:string;
  /** Preenchido somente para F4G com dimensões corretas. */
  sheetRow:(string|number)[]|null;
  operationCount:number;
  reason:string;
}
export interface Format4ReviewOperation {
  pieceCode:string;
  pieceId:string;
  sourceIndex:number;
  operationId:string;
  operationType:string;
  face:string;
  xMm:number|null;
  yMm:number|null;
  widthMm:number|null;
  heightMm:number|null;
  depthMm:number|null;
  diameterMm:number|null;
  angle:number|null;
  tool:string;
  originalF4gCommand:string;
  status:"PENDENTE_NO_F4INTEGRATE";
  pendingReason:string;
}
const numeric=(n:number)=>Number(n.toFixed(3)).toString();
const valid=(n:number|null):n is number=>n!==null&&Number.isFinite(n)&&n>0;
const clean=(s:string,max=130)=>s.replace(/[\r\n\t"();{}]/g," ").trim().slice(0,max);
const labelFields=["projeto","cliente","id","peca","dimensao","chapa",
  "obs","mod","programaa","programab","imagema"] as const;
const safeName=(s:string)=>s.replace(/[^a-zA-Z0-9_-]/g,"_").slice(0,38)||"PECA";
function namesFor(p:Piece,index:number){
  // Prefixo e índice impedem colisão mesmo com códigos/IDs duplicados.
  const stem="REV_"+String(index+1).padStart(4,"0")+"_"+safeName(p.code);
  return {program:stem+".f4g",document:stem+".pendencia.txt",stem};
}
function detailsFor(p:Piece,op:CNCOperation):string{
  const v=(n:number|null)=>n===null||!Number.isFinite(n)?"NÃO INFORMADO":numeric(n);
  return [
    "ID="+clean(op.id),"TIPO="+clean(op.type),"FACE="+clean(op.face),
    "X="+v(op.x),"Y="+v(op.y),"LARGURA="+v(op.width),"ALTURA="+v(op.height),
    "Ø="+v(op.diameter),"PROFUNDIDADE="+v(op.depth),
    "ANGULO="+v(op.angle),"FERRAMENTA="+clean(op.tool??"não informada"),
  ].join(" | ");
}
export function format4ReviewOperationRows(pieces:readonly Piece[]):Format4ReviewOperation[]{
  return pieces.flatMap((p,sourceIndex)=>p.operations.map(op=>({
    pieceCode:p.code,pieceId:p.id,sourceIndex,operationId:op.id,
    operationType:op.type,face:op.face,xMm:op.x,yMm:op.y,
    widthMm:op.width,heightMm:op.height,depthMm:op.depth,
    diameterMm:op.diameter,angle:op.angle,tool:op.tool??"",
    originalF4gCommand:typeof op.metadata["format4RawCommand"]==="string"
      ?op.metadata["format4RawCommand"]:"",
    status:"PENDENTE_NO_F4INTEGRATE" as const,
    pendingReason:valid(p.width)&&valid(p.height)&&valid(p.thickness)
      ?explainF4gOperation(op,p.width,p.height,p.thickness)
        ??"Conferir o programa F4G emitido, a ferramenta e a simulação no F4Integrate"
      :"Dimensões/espessura desconhecidas; conferir antes de criar usinagem",
  })));
}
export function buildFormat4ReviewDrafts(project:Project,pieces:readonly Piece[],
  generatedSourceIndices:ReadonlySet<number>,blocked:readonly {code:string;reason:string}[]
):Format4ReviewDraft[]{
  return pieces.flatMap<Format4ReviewDraft>((p,index)=>{
    if(generatedSourceIndices.has(index))return [];
    const {program,document,stem}=namesFor(p,index);
    const blockers=blocked.filter(b=>b.code===p.code).map(b=>b.reason);
    const reason=blockers.join(" | ")||"Peça sem F4G CNC completo; conferir cada operação";
    const summary=[
      "F4INTEGRATE — RASCUNHO PARA EDIÇÃO / HOMOLOGAÇÃO",
      "NAO EXECUTAR: NENHUMA USINAGEM DESTA PECA FOI GERADA NESTE ARQUIVO.",
      "PECA: "+clean(p.code)+" | ID: "+clean(p.id),
      "ORIGEM: "+clean(p.origin.file),
      "MOTIVOS: "+clean(reason,2000),
      "OPERAÇÕES DECLARADAS: "+String(p.operations.length),
      ...p.operations.map(op=>detailsFor(p,op)),
      "As operações completas e comandos originais ficam em F4G_TODAS_OPERACOES_REVISAO.csv.",
      "Edite/valide no F4Integrate usando Toolbox/Outfit reais antes de produzir.",
    ];
    if(!valid(p.width)||!valid(p.height)||!valid(p.thickness)){
      return [{
        pieceId:p.id,pieceCode:p.code,sourceIndex:index,filename:document,
        kind:"TEXT_REVIEW_ONLY" as const,sheetRow:null,
        content:summary.join("\r\n")+"\r\n",operationCount:p.operations.length,reason,
      }];
    }
    const length=p.width, width=p.height, thickness=p.thickness;
    const material=clean(p.material||project.settings.sheet.material||"");
    const module=clean(p.felderSheetLabels?.["mod"]||
      [p.module?.number,p.module?.description].filter(Boolean).join(" - "));
    const metadata={
      projeto:clean(p.felderSheetLabels?.["projeto"]||p.felderLabelProject||project.name),
      cliente:clean(p.felderSheetLabels?.["cliente"]||project.client),
      id:stem,peca:clean(p.felderSheetLabels?.["peca"]||p.name||p.code),
      dimensao:numeric(length)+"x"+numeric(width)+"x"+numeric(thickness),
      chapa:clean(p.felderSheetLabels?.["chapa"]||material),
      obs:clean("PENDENTE DE REVISÃO F4INTEGRATE"),
      mod:module,programaa:stem,programab:"",imagema:"",
    };
    const angle=p.felderSheetAngle===1||p.felderSheetAngle===2
      ?p.felderSheetAngle:p.grainDirection==="horizontal"?1:2;
    const [sheetLength,sheetWidth]=format4XlsxDimensions(
      length,width,format4XlsxDimensionMode(project));
    const sheetRow:(string|number)[]=[
      material,program,0,valid(p.quantity)?Math.max(1,Math.trunc(p.quantity)):1,
      0,angle,sheetLength,sheetWidth,
      ...labelFields.map(key=>key+'="'+clean(metadata[key])+'"'),
    ];
    const f4g=[
      "[version]",'versioninfo="1.7.5.185"',"[/version]",
      "[header]","l="+numeric(length),"h="+numeric(width),
      "t="+numeric(thickness),"isinch=0",'area="AD1"',
      'outfit="Default"', "[/header]","",
      'G107P"TemplateDivinize"X('+numeric(length)+"/2)Y("+
        numeric(width)+"/2)V1W0S0Q0:",
      ...labelFields.map(key=>"{"+key+'}=("'+clean(metadata[key])+'");'),
      "",
      "// ATENCAO: RASCUNHO. NAO CONTEM COMANDOS DE USINAGEM ATIVOS.",
      "// A obra CNC deve ser preparada e homologada no F4Integrate.",
      ...summary.map(s=>"// "+clean(s,1000)),
      "// ANGLE="+String(angle)+" (revisar veio e orientação).",
    ];
    // As linhas G107 do template são metadados, sem G241/G231/G81 etc.
    return [{
      pieceId:p.id,pieceCode:p.code,sourceIndex:index,filename:program,
      kind:"F4G_REVIEW_ONLY" as const,sheetRow,
      content:f4g.join("\r\n")+"\r\n",
      operationCount:p.operations.length,reason,
    }];
  });
}
