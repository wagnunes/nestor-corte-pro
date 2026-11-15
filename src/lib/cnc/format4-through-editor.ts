/**
 * Rascunhos editáveis F4Integrate para TODO furo passante original.
 * Independem de Outfit, Toolbox, homologação e dos demais bloqueios da peça.
 * Não geram ciclos G81/G241/G231 nem qualquer movimento executável.
 */
import type {Piece} from "./types";
import {auditFormat4ThroughStudy} from "./format4-through-study";

export interface Format4ThroughEditorDraft {
  sourceIndex:number;
  pieceCode:string;
  filename:string;
  kind:"F4G_EDITOR_SEM_USINAGEM"|"TEXTO_SEM_DIMENSOES";
  operationCount:number;
  content:string;
}
const validDimension=(v:number|null):v is number=>
  v!==null&&Number.isFinite(v)&&v>0;
const safe=(value:unknown,max=180)=>
  String(value??"NAO INFORMADO").replace(/[\r\n\t"();{}]/g," ").trim().slice(0,max);
const literal=(n:number|null)=>n===null||!Number.isFinite(n)?"NAO INFORMADO":String(n);
const safeFilename=(code:string)=>
  (code.replace(/[^A-Za-z0-9_-]/g,"_").slice(0,36)||"PECA");

/**
 * Um arquivo por PEÇA com passantes, qualquer face e diâmetro, incluindo peças
 * bloqueadas no pós principal. Face lateral/B não é transformada em TOP.
 * Rascunhos .f4g têm somente cabeçalho, template de etiqueta e comentários.
 */
export function buildFormat4ThroughEditorDrafts(pieces:readonly Piece[]):Format4ThroughEditorDraft[]{
  const rows=auditFormat4ThroughStudy(pieces);
  const grouped=new Map<number,typeof rows>();
  for(const row of rows){
    const batch=grouped.get(row.sourceIndex)??[];
    batch.push(row);
    grouped.set(row.sourceIndex,batch);
  }
  const drafts:Format4ThroughEditorDraft[]=[];
  for(const [index,operations] of grouped){
    const piece=pieces[index]!;
    const base="PASSANTES_EDICAO_"+String(index+1).padStart(4,"0")+"_"+
      safeFilename(piece.code);
    const details=operations.map((op,i)=>[
      "FURO_"+String(i+1),
      "ID="+safe(op.operationId),
      "FACE="+safe(op.face),
      "FACE_ORIGEM="+safe(op.sourceFace),
      "LATERAL_ORIGEM="+safe(op.lateralFace),
      "DIAMETRO_MM="+literal(op.diameterMm),
      "X_ORIGINAL_MM="+literal(op.x),
      "Y_ORIGINAL_MM="+literal(op.y),
      "PROFUNDIDADE_MM="+literal(op.depthMm),
      "ESPESSURA_MM="+literal(op.thicknessMm),
      "CAMPOS_A_REVISAR="+safe(op.missingFields.join(",")),
    ].join(" | "));
    const notice=[
      "F4INTEGRATE — PASSANTES DE TODOS OS DIAMETROS / FACES",
      "LIBERADO PARA EDICAO SEM EXIGIR HOMOLOGACAO.",
      "NAO LIBERADO PARA EXECUCAO NA CNC. ARQUIVO SEM USINAGENS ATIVAS.",
      "A coordenada X/Y e a face são mantidas como declaradas na origem.",
      "NENHUM comando G81 passante, Z0, UL, LL ou percurso foi inferido.",
      "PECA="+safe(piece.code)+" | ID="+safe(piece.id),
      "TOTAL_PASSANTES="+String(operations.length),
      ...details,
      "Completar/verificar o percurso no ambiente Felder antes de usar na maquina.",
    ];
    if(!validDimension(piece.width)||!validDimension(piece.height)||
        !validDimension(piece.thickness)){
      drafts.push({sourceIndex:index,pieceCode:piece.code,
        filename:base+".txt",kind:"TEXTO_SEM_DIMENSOES",
        operationCount:operations.length,content:notice.join("\r\n")+"\r\n"});
      continue;
    }
    const lines=[
      "[version]",'versioninfo="1.7.5.185"',"[/version]",
      "[header]","l="+String(piece.width),"h="+String(piece.height),
      "t="+String(piece.thickness),"isinch=0",'area="AD1"',
      'outfit="Default"',"[/header]","",
      'G107P"TemplateDivinize"X('+String(piece.width)+
        "/2)Y("+String(piece.height)+"/2)V1W0S0Q0:",
      '{peca}=("'+safe(piece.code)+'");',
      '{id}=("'+safe(piece.id)+'");',
      '{obs}=("SOMENTE EDICAO - SEM MOVIMENTOS CNC");',"",
      ...notice.map(line=>"// "+safe(line,1000)),
    ];
    drafts.push({sourceIndex:index,pieceCode:piece.code,
      filename:base+".f4g",kind:"F4G_EDITOR_SEM_USINAGEM",
      operationCount:operations.length,content:lines.join("\r\n")+"\r\n"});
  }
  return drafts;
}
export function format4ThroughEditorManifestCsv(
  drafts:readonly Format4ThroughEditorDraft[]):string{
  const cell=(v:string|number)=>'"'+String(v).replace(/"/g,'""')+'"';
  return [
    "indice_peca;codigo;arquivo;tipo;furos_passantes;status;execucao_cnc",
    ...drafts.map(d=>[
      d.sourceIndex+1,d.pieceCode,d.filename,d.kind,d.operationCount,
      "LIBERADO_PARA_EDICAO_SEM_HOMOLOGACAO","NAO_LIBERADO_PARA_EXECUCAO",
    ].map(cell).join(";")),
  ].join("\r\n");
}
