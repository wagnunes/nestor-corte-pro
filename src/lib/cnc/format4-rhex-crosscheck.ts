/** Confronto RHEX opcional, EXCLUSIVO do exportador F4Integrate.
 * Nenhuma correspondência altera o projeto ou autoriza ferramenta/comando CNC.
 * O índice Job só vale se foi preservado explicitamente na operação importada.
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
const code=(p:RawPart):string=>String(p.LabelData?.["smart_14"]?.Value ?? "").trim();
const isObject=(v:unknown):v is Record<string,unknown>=>typeof v==="object"&&v!==null&&!Array.isArray(v);
const matchesGeometry=(job:RawJob,op:CNCOperation)=>
  Boolean(face(job.Face)) && mm(job.CenterX,op.x) && mm(job.CenterY,op.y)
  && typeof job.Radius==="number" && mm(2*job.Radius,op.diameter)
  && mm(job.Depth,op.depth);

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
  candidateJobIndices:string;
  originalJobIndex:number|null;
  status:"AMBIGUO"|"SEM_CORRESPONDENCIA"|"INDICE_NAO_COMPROVADO";
}
export interface Format4RhexIndexProof {
  pieceCode:string;
  operationId:string;
  originalJobIndex:number;
  lateralFace:"LEFT"|"RIGHT";
  status:"INDICE_ORIGINAL_CONFERIDO";
}
export interface Format4RhexCrosscheckResult {
  findings:Format4RhexCrosscheckFinding[];
  indexedProofs:Format4RhexIndexProof[];
  pieces: Piece[];
  matchedOperations: number;
  indexedMatchedOperations: number;
  invalidIndexOperations: number;
  unmatchedOperations: number;
  ambiguousOperations: number;
  filename: string;
  referencePartCount: number;
  referenceJobCount: number;
  referenceLateralJobCount: number;
}

export function crosscheckFormat4RhexFaces(pieces:readonly Piece[],raw:unknown,filename:string):Format4RhexCrosscheckResult {
  if(!isObject(raw)||!Array.isArray(raw["Parts"]))throw new Error("Referência RHEX inválida: Parts não encontrado.");
  const source=(raw["Parts"] as unknown[]).filter(isObject) as RawPart[];
  const referencePartCount=source.length;
  const referenceJobCount=source.reduce((sum,part)=>sum+(Array.isArray(part.Jobs)?part.Jobs.length:0),0);
  const referenceLateralJobCount=source.reduce((sum,part)=>sum+(Array.isArray(part.Jobs)
    ? part.Jobs.filter(job=>Boolean(face(job.Face))).length : 0),0);
  const byCode=new Map<string,RawPart[]>();
  for(const p of source) {
    const id=code(p);if(!id)continue;
    byCode.set(id,[...(byCode.get(id)??[]),p]);
  }
  let matchedOperations=0,indexedMatchedOperations=0,invalidIndexOperations=0;
  let unmatchedOperations=0,ambiguousOperations=0;
  const findings:Format4RhexCrosscheckFinding[]=[];
  const indexedProofs:Format4RhexIndexProof[]=[];
  const out=pieces.map(p=>{
    const candidates=(byCode.get(p.code.trim())??[]).filter(part=>
      mm(part.XLength,p.width)&&mm(part.YLength,p.height));
    let changed=false;
    const operations=p.operations.map(op=>{
      if(!["HOLE","BLIND_HOLE","THROUGH_HOLE","DRILLING"].includes(op.type)
        || op.face!=="unknown")return op;
      // Nunca substituir Face já presente, ainda que contraditória.
      if(op.metadata["rhexRawFace"]!==undefined&&op.metadata["rhexRawFace"]!==null&&String(op.metadata["rhexRawFace"]).trim())return op;
      const matches=candidates.flatMap(part=>(part.Jobs??[]).flatMap((job,index)=>
        matchesGeometry(job,op) ? [{face:face(job.Face) as "LEFT"|"RIGHT",index}]:[]));
      const uniquePiece=candidates.length===1;
      const hasIndex=op.metadata["rhexJobIndex"]!==undefined&&op.metadata["rhexJobIndex"]!==null;
      const originalIndex=typeof op.metadata["rhexJobIndex"]==="number"
        && Number.isInteger(op.metadata["rhexJobIndex"])&&op.metadata["rhexJobIndex"]>=0
        ? op.metadata["rhexJobIndex"]:null;
      const addFinding=(status:Format4RhexCrosscheckFinding["status"])=>{
        findings.push({
          pieceCode:p.code,pieceId:p.id,operationId:op.id,
          xMm:op.x,yMm:op.y,diameterMm:op.diameter,depthMm:op.depth,
          candidateCount:matches.length,candidateFaces:[...new Set(matches.map(m=>m.face))].sort().join(","),
          candidateJobIndices:matches.map(m=>String(m.index)).join(","),
          originalJobIndex:originalIndex,status,
        });
      };
      // O índice explícito deve ser conferido contra o MESMO Job da peça única,
      // incluindo todos os atributos. Não usar posição na lista de operações
      // como substituto do índice de origem perdido.
      if(hasIndex){
        const indexedJob=originalIndex!==null && uniquePiece ? candidates[0]?.Jobs?.[originalIndex] : undefined;
        if(originalIndex!==null && op.metadata["source"]==="rhex" && indexedJob && matchesGeometry(indexedJob,op)){
          const side=face(indexedJob.Face) as "LEFT"|"RIGHT";
          matchedOperations++;indexedMatchedOperations++;changed=true;
          indexedProofs.push({pieceCode:p.code,operationId:op.id,originalJobIndex:originalIndex,lateralFace:side,status:"INDICE_ORIGINAL_CONFERIDO"});
          return {...op,metadata:{...op.metadata,rhexRawFace:side==="LEFT"?"Left":"Right",
            rhexLateralFace:side,f4gRhexIndexVerified:true,
            f4gRhexReferenceFile:filename,f4gRhexReferenceOnly:true}} as CNCOperation;
        }
        invalidIndexOperations++;addFinding("INDICE_NAO_COMPROVADO");
        // Se havia evidência lateral, a confirmação manual como TOP não é segura.
        if(matches.length){
          changed=true;return {...op,metadata:{...op.metadata,f4gRhexAmbiguousLateral:true}};
        }
        return op;
      }
      if(!uniquePiece || matches.length!==1){
        if(matches.length>1||candidates.length>1)ambiguousOperations++;else unmatchedOperations++;
        addFinding(matches.length>1||candidates.length>1?"AMBIGUO":"SEM_CORRESPONDENCIA");
        if(matches.length){
          changed=true;return {...op,metadata:{...op.metadata,f4gRhexAmbiguousLateral:true}};
        }
        return op;
      }
      matchedOperations++;changed=true;
      const only=matches[0];
      if (!only) return op;
      // Correspondência geométrica singular, sem alegar índice original preservado.
      return {...op,metadata:{...op.metadata,rhexRawFace:only.face==="LEFT"?"Left":"Right",
        rhexLateralFace:only.face,rhexJobIndex:only.index,
        f4gRhexReferenceFile:filename,f4gRhexReferenceOnly:true}} as CNCOperation;
    });
    return changed?{...p,operations}:p;
  });
  return {pieces:out,matchedOperations,indexedMatchedOperations,invalidIndexOperations,
    unmatchedOperations,ambiguousOperations,filename,findings,indexedProofs,
    referencePartCount,referenceJobCount,referenceLateralJobCount};
}
