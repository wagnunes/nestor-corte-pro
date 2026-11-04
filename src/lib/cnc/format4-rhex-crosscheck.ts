/** Cruzamento opcional somente para a auditoria F4Integrate.
 * Nunca modifica peças do projeto nem cria comandos de furação.
 * Correspondência exige código SMART e dimensões da peça + geometria única do furo.
 */
import type { Piece,CNCOperation } from "./types";

type RawJob = { Face?:unknown; CenterX?:unknown; CenterY?:unknown; Radius?:unknown; Depth?:unknown };
type RawPart = {XLength?:unknown;YLength?:unknown;LabelData?:Record<string,{Value?:unknown}>;Jobs?:RawJob[]};
const mm=(a:unknown,b:number|null):boolean=>typeof a==="number"&&Number.isFinite(a)
  && b!==null&&Number.isFinite(b)&&Math.abs(a-b)<=0.01;
const face=(v:unknown):"LEFT"|"RIGHT"|""=>{
  const x=typeof v==="string"?v.trim().toUpperCase():"";
  return x==="LEFT"||x==="RIGHT"?x:"";
};
const code=(p:RawPart):string=>String(p.LabelData?.smart_14?.Value ?? "").trim();
const isObject=(v:unknown):v is Record<string,unknown>=>typeof v==="object"&&v!==null&&!Array.isArray(v);

export interface Format4RhexCrosscheckFinding {
  pieceCode:string;
  pieceId:string;
  operationId:string;
  xMm:number|null;
  yMm:number|null;
  diameterMm:number|null;
  depthMm:number|null;
  candidateCount:number;
  candidateFaces:string;
  status:"AMBIGUO"|"SEM_CORRESPONDENCIA";
}
export interface Format4RhexCrosscheckResult {
  findings:Format4RhexCrosscheckFinding[];
  pieces: Piece[];
  matchedOperations: number;
  unmatchedOperations: number;
  ambiguousOperations: number;
  filename: string;
}

export function crosscheckFormat4RhexFaces(pieces:readonly Piece[],raw:unknown,filename:string):Format4RhexCrosscheckResult {
  if(!isObject(raw)||!Array.isArray(raw.Parts))throw new Error("Referência RHEX inválida: Parts não encontrado.");
  const source=(raw.Parts as unknown[]).filter(isObject) as RawPart[];
  // Não há inferência por ordem/nome/material. Um ID SMART deve ser único.
  const byCode=new Map<string,RawPart[]>();
  for(const p of source) {
    const id=code(p);if(!id)continue;
    byCode.set(id,[...(byCode.get(id)??[]),p]);
  }
  let matchedOperations=0,unmatchedOperations=0,ambiguousOperations=0;
  const findings:Format4RhexCrosscheckFinding[]=[];
  const out=pieces.map(p=>{
    const candidates=(byCode.get(p.code.trim())??[]).filter(part=>
      mm(part.XLength,p.width)&&mm(part.YLength,p.height));
    let changed=false;
    const operations=p.operations.map(op=>{
      if(!["HOLE","BLIND_HOLE","THROUGH_HOLE","DRILLING"].includes(op.type)
        || op.face!=="unknown")return op;
      // Não substituir metadados originais já existentes, ainda que conflitem.
      if(op.metadata.rhexRawFace!==undefined&&op.metadata.rhexRawFace!==null&&String(op.metadata.rhexRawFace).trim())return op;
      const matches=candidates.flatMap(part=>(part.Jobs??[]).flatMap((job,index)=>
        face(job.Face) && mm(job.CenterX,op.x) && mm(job.CenterY,op.y)
        && typeof job.Radius==="number" && mm(2*job.Radius,op.diameter)
        && mm(job.Depth,op.depth)
        ? [{face:face(job.Face),index}]:[]));
      if(matches.length!==1) {
        if(matches.length>1)ambiguousOperations++;else unmatchedOperations++;
        findings.push({
          pieceCode:p.code,pieceId:p.id,operationId:op.id,
          xMm:op.x,yMm:op.y,diameterMm:op.diameter,depthMm:op.depth,
          candidateCount:matches.length,candidateFaces:[...new Set(matches.map(m=>m.face))].sort().join(","),
          status:matches.length>1?"AMBIGUO":"SEM_CORRESPONDENCIA",
        });
        return op;
      }
      matchedOperations++;changed=true;
      const only=matches[0]!;
      return {...op,metadata:{...op.metadata,rhexRawFace:only.face==="LEFT"?"Left":"Right",
        rhexLateralFace:only.face,rhexJobIndex:only.index,
        f4gRhexReferenceFile:filename,f4gRhexReferenceOnly:true}} as CNCOperation;
    });
    return changed?{...p,operations}:p;
  });
  return {pieces:out,matchedOperations,unmatchedOperations,ambiguousOperations,filename,findings};
}
