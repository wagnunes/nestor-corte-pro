/** Vínculos explícitos entre peças do mesmo projeto de móveis.
 * Uma prateleira/divisória contém uma cota de montagem INFORMADA pelo operador,
 * em um eixo local de uma lateral com orientação compatível. Não inferimos posição
 * 3D a partir de dimensões, módulo ou sequência de importação.
 *
 * Dependências em CNCOperation.metadata apontam para o ID da peça fonte.
 * O cálculo puro é atômico; apenas o commit do store persiste alterações.
 * Nenhuma ação modifica toolpaths, pós-processadores, face ou diâmetro. */
import type { CNCOperation, Piece } from "./types";
import { graphicEditable, validateGraphicPlacement } from "./piece-graphic-editor";

export type AssemblyKind = "shelf" | "divider";
export type AssemblyAxis = "x" | "y";
export interface AssemblyChange {
  pieces: Piece[];
  error: string | null;
  changedOperations: number;
  affectedPieces: number;
}
export interface AssemblyLink {
  sourceId: string;
  axis: AssemblyAxis;
  offsetMm: number;
}
const mm=(v:number)=>Math.round(v*1000)/1000;
const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v);
const failed=(pieces:readonly Piece[],error:string):AssemblyChange=>({
  pieces:pieces as Piece[],error,changedOperations:0,affectedPieces:0,
});
const HOLES=new Set(["HOLE","BLIND_HOLE","THROUGH_HOLE","DRILLING","DOWEL","MINIFIX"]);
const keys=["assemblySourcePieceId","assemblyAxis","assemblyOffsetMm"] as const;
const linked=(op:CNCOperation)=>keys.some(key=>op.metadata[key]!=null);
const sharedModule=(source:Piece,target:Piece):string|null=>{
  const a=(source.module?.number??"").trim(), b=(target.module?.number??"").trim();
  if(a!==b) return "As peças possuem módulos diferentes ou apenas uma informa o módulo.";
  // Se não há módulo no arquivo, a escolha explícita de origem e destino
  // é obrigatória na interface. Não há associação automática entre arquivos.
  return null;
};
const duplicatePosition=(ops:readonly CNCOperation[],candidate:CNCOperation)=>ops.some(other=>
  other.id!==candidate.id && other.type===candidate.type &&
  other.face===candidate.face && other.tool===candidate.tool &&
  other.depth===candidate.depth && other.diameter===candidate.diameter &&
  other.width===candidate.width && other.height===candidate.height &&
  other.angle===candidate.angle &&
  finite(other.x)&&finite(other.y)&&finite(candidate.x)&&finite(candidate.y) &&
  Math.abs(other.x-candidate.x)<0.0005 &&
  Math.abs(other.y-candidate.y)<0.0005
);
const validSource=(source:Piece,target:Piece):string|null=>{
  if(source.id===target.id)return "Origem e destino precisam ser peças diferentes.";
  if(source.quantity!==1||target.quantity!==1)
    return "A associação requer peças com quantidade 1 para evitar vínculos ambíguos.";
  const moduleError=sharedModule(source,target);
  if(moduleError)return moduleError;
  if(!finite(source.thickness)||source.thickness<=0)
    return "A peça de referência precisa ter espessura definida.";
  return null;
};

export function assemblyAxis(kind:AssemblyKind):AssemblyAxis{
  return kind==="shelf"?"y":"x";
}
export function readAssemblyLink(op:CNCOperation):AssemblyLink|null{
  const id=op.metadata["assemblySourcePieceId"],axis=op.metadata["assemblyAxis"];
  const offset=op.metadata["assemblyOffsetMm"];
  if(typeof id!=="string"||!id.trim()||(axis!=="x"&&axis!=="y")||
     !finite(offset))return null;
  return {sourceId:id,axis,offsetMm:offset};
}
export function countAssemblyDependents(pieces:readonly Piece[],sourceId:string):number{
  return pieces.reduce((total,p)=>total+p.operations.filter(op=>
    readAssemblyLink(op)?.sourceId===sourceId).length,0);
}

/** Cria referência explicitamente e vincula furos existentes sem movê-los.
 * A cota informada deve coincidir com outra já registrada para a mesma origem.
 * A distância de cada furo à cota é preservada nas sincronizações futuras. */
export function associateAssemblyOperations(
  pieces:readonly Piece[],sourceId:string,targetId:string,ids:readonly string[],
  kind:AssemblyKind,positionMm:number,
):AssemblyChange {
  const source=pieces.find(p=>p.id===sourceId),target=pieces.find(p=>p.id===targetId);
  if(!source||!target)return failed(pieces,"Peça de origem ou de destino não encontrada no projeto.");
  if(kind!=="shelf"&&kind!=="divider")return failed(pieces,"Tipo de referência inválido.");
  const error=validSource(source,target);if(error)return failed(pieces,error);
  if(!finite(positionMm)||positionMm<0)return failed(pieces,"Informe uma cota de montagem válida em milímetros.");
  if(!ids.length||new Set(ids).size!==ids.length)return failed(pieces,"Selecione um ou mais furos distintos.");
  const axis=assemblyAxis(kind);
  const axisLength=axis==="x"?target.width:target.height;
  if(!finite(axisLength)||axisLength<=0||positionMm>axisLength+1e-5)
    return failed(pieces,"A cota informada está fora do eixo da peça de destino.");
  const existing=source.assemblyReference;
  if(existing && (existing.kind!==kind||existing.axis!==axis||
      !finite(existing.positionMm)||Math.abs(existing.positionMm-positionMm)>0.0005))
    return failed(pieces,"A peça de referência já possui outra cota. Atualize-a no comando de sincronização.");
  if(target.assemblyReference||source.operations.some(op=>linked(op)))
    return failed(pieces,"Vínculos em cadeia não são permitidos nesta primeira versão.");
  const selected=new Set(ids), found=target.operations.filter(op=>selected.has(op.id));
  if(found.length!==ids.length)return failed(pieces,"A seleção contém um furo inexistente.");
  for(const op of found){
    if(!HOLES.has(op.type)||!graphicEditable(op)||
       (op.face!=="TOP"&&op.face!=="BOTTOM")||
       !finite(op.depth)||op.depth<=0)
      return failed(pieces,"Selecione apenas furações simples com diâmetro, profundidade e face válidos.");
    if(linked(op) && readAssemblyLink(op)?.sourceId!==sourceId)
      return failed(pieces,"Desvincule primeiro a operação associada a outra peça.");
    if(validateGraphicPlacement(target,op))
      return failed(pieces,"Uma furação selecionada não está dentro do contorno da lateral.");
  }
  let changed=0;
  const newTarget:Piece={...target,operations:target.operations.map(op=>{
    if(!selected.has(op.id))return op;
    const offset=mm(op[axis]!-positionMm);
    const old=readAssemblyLink(op);
    if(old?.sourceId===sourceId&&old.axis===axis&&Math.abs(old.offsetMm-offset)<0.0005)return op;
    changed++;
    return {...op,metadata:{...op.metadata,
      assemblySourcePieceId:sourceId,assemblyAxis:axis,assemblyOffsetMm:offset}};
  })};
  const newSource:Piece=existing?source:{
    ...source,assemblyReference:{kind,axis,positionMm:mm(positionMm)}
  };
  if(!changed&&newSource===source)return {pieces:pieces as Piece[],error:null,changedOperations:0,affectedPieces:0};
  return {pieces:pieces.map(p=>p.id===sourceId?newSource:p.id===targetId?newTarget:p),
    error:null,changedOperations:changed,affectedPieces:changed?1:0};
}

/** Atualiza a cota da fonte e TODOS os furos associados em um único lote.
 * Detecta drift de edição manual: se a furação já não estiver na posição
 * esperada, exige nova associação, nunca sobrescreve silenciosamente. */
export function moveAssemblyReference(
  pieces:readonly Piece[],sourceId:string,newPositionMm:number,
):AssemblyChange {
  const source=pieces.find(p=>p.id===sourceId);
  if(!source?.assemblyReference)return failed(pieces,"A peça não possui referência de montagem cadastrada.");
  const ref=source.assemblyReference;
  if(ref.axis!==assemblyAxis(ref.kind)||!finite(ref.positionMm)||ref.positionMm<0)
    return failed(pieces,"Referência de montagem inválida.");
  if(!finite(newPositionMm)||newPositionMm<0)
    return failed(pieces,"Informe uma posição de montagem positiva em milímetros.");
  const position=mm(newPositionMm), delta=mm(position-ref.positionMm);
  if(Math.abs(delta)<0.0005)return {pieces:pieces as Piece[],error:null,changedOperations:0,affectedPieces:0};
  let changed=0, affected=0;
  const output:Piece[]=[];
  for(const piece of pieces){
    if(piece.id===sourceId){
      output.push({...piece,assemblyReference:{...ref,positionMm:position}});
      continue;
    }
    const selected=piece.operations.filter(op=>op.metadata["assemblySourcePieceId"]===sourceId);
    if(!selected.length){output.push(piece);continue;}
    const error=validSource(source,piece);if(error)return failed(pieces,error);
    const length=ref.axis==="x"?piece.width:piece.height;
    if(!finite(length)||position>length+0.0005)
      return failed(pieces,"A nova cota ultrapassa o eixo útil da peça "+piece.code+".");
    if(piece.assemblyReference)return failed(pieces,"O módulo contém um vínculo em cadeia, não suportado.");
    const updated=piece.operations.map(op=>{
      if(op.metadata["assemblySourcePieceId"]!==sourceId)return op;
      const link=readAssemblyLink(op);
      if(!link||link.axis!==ref.axis||!HOLES.has(op.type)||!graphicEditable(op)||
         !finite(op.depth)||op.depth<=0)
        return op; // detected and rejected immediately below
      return {...op,[link.axis]:mm(position+link.offsetMm),metadata:{...op.metadata}};
    });
    for(let i=0;i<piece.operations.length;i++){
      const old=piece.operations[i]!,next=updated[i]!;
      if(old.metadata["assemblySourcePieceId"]!==sourceId)continue;
      const link=readAssemblyLink(old);
      if(!link||link.axis!==ref.axis||next===old)
        return failed(pieces,"Existe vínculo inválido ou furação não editável. Corrija antes de sincronizar.");
      if(Math.abs(old[ref.axis]!-mm(ref.positionMm+link.offsetMm))>0.01)
        return failed(pieces,"O furo "+old.id+" foi movido manualmente; revise o vínculo antes de sincronizar.");
      const placement=validateGraphicPlacement(piece,next);
      if(placement)return failed(pieces,"Peça "+piece.code+", furo "+old.id+": "+placement);
      if(duplicatePosition(updated,next))
        return failed(pieces,"A nova cota criaria duas usinagens idênticas na peça "+piece.code+".");
      changed++;
    }
    affected++;
    output.push({...piece,operations:updated});
  }
  if(!changed)return failed(pieces,"A peça de referência não possui furos associados; a atualização foi cancelada.");
  return {pieces:output,error:null,changedOperations:changed,affectedPieces:affected};
}

/** Desfaz links, mantendo as coordenadas CNC físicas e sua auditoria original. */
export function unlinkAssemblyOperations(
  pieces:readonly Piece[],targetId:string,ids:readonly string[],
):AssemblyChange{
  const target=pieces.find(p=>p.id===targetId);
  if(!target)return failed(pieces,"Peça de destino não encontrada.");
  if(!ids.length||new Set(ids).size!==ids.length)
    return failed(pieces,"Selecione operações distintas.");
  const selected=new Set(ids);
  if(target.operations.filter(op=>selected.has(op.id)).length!==ids.length)
    return failed(pieces,"Há operação inexistente na seleção.");
  let changed=0;
  const updated:Piece={...target,operations:target.operations.map(op=>{
    if(!selected.has(op.id)||!linked(op))return op;
    const metadata={...op.metadata};
    for(const key of keys)delete metadata[key];
    changed++;
    return {...op,metadata};
  })};
  if(!changed)return {pieces:pieces as Piece[],error:null,changedOperations:0,affectedPieces:0};
  return {pieces:pieces.map(p=>p.id===targetId?updated:p),error:null,changedOperations:changed,affectedPieces:1};
}
