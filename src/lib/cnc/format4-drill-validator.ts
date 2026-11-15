/** Pré-validação documental de furações para F4Integrate.
 * Não escolhe ferramentas nem converte referências Z0 em trajetória.
 * Nenhum resultado significa "liberado para operar a profit H100".
 */
import type { CNCOperation, Piece } from "./types";
import {
  FORMAT4_DRILL_REFERENCE, FORMAT4_REFERENCE_DRILLS, FORMAT4_REFERENCE_OUTFIT,
  type Format4DrillKind,
} from "./format4-drill-reference";

export type Format4DrillSeverity = "BLOCK" | "REVIEW";
export interface Format4DrillFinding {
  pieceCode:string;
  pieceId:string;
  operationId:string;
  kind:Format4DrillKind;
  diameterMm:number|null;
  depthMm:number|null;
  face:string;
  code:string;
  severity:Format4DrillSeverity;
  message:string;
  referenceToolIds:string[];
  observedSlots:string[];
}
const holes = new Set<CNCOperation["type"]>(["HOLE","DRILLING","BLIND_HOLE","THROUGH_HOLE"]);
const valid = (n:number|null):n is number => n!==null && Number.isFinite(n) && n>0;
const mm=(a:number,b:number)=>Math.abs(a-b)<=0.001;
export function reviewFormat4Drilling(pieces:readonly Piece[]):Format4DrillFinding[] {
  const findings:Format4DrillFinding[]=[];
  for(const piece of pieces) for(const op of piece.operations) {
    if(!holes.has(op.type))continue;
    const kind:Format4DrillKind=op.type==="THROUGH_HOLE"?"THROUGH":"BLIND";
    const matching=valid(op.diameter)
      ? FORMAT4_REFERENCE_DRILLS.filter(tool=>tool.kind===kind&&mm(tool.diameterMm,op.diameter!))
      : [];
    // Disponibilidade Ø3 informada pelo usuário para a profit H100.
    // Não presume tipo físico de broca, slot no Outfit, UL/LL ou Z0.
    // O tipo passante continua dependente de comando F4G homologado.
    const operatorReported3mm = valid(op.diameter) && mm(op.diameter,3);
    const slots=valid(op.diameter)
      ? FORMAT4_REFERENCE_OUTFIT.filter(slot=>slot.kind===kind&&mm(slot.diameterMm,op.diameter!))
      : [];
    const add=(code:string,severity:Format4DrillSeverity,message:string)=>{
      findings.push({
        pieceCode:piece.code,pieceId:piece.id,operationId:op.id,
        kind,diameterMm:op.diameter,depthMm:op.depth,face:op.face,
        code,severity,message,referenceToolIds:matching.map(t=>t.id),
        observedSlots:slots.map(s=>s.slot),
      });
    };
    if(op.face!=="TOP") add(
      "FACE_NOT_TOP","BLOCK",
      op.face==="unknown"?"Face não informada: confirmar individualmente":"Face inferior não suportada no F4G piloto",
    );
    if(!valid(op.diameter))add("DIAMETER_INVALID","BLOCK","Diâmetro do furo ausente ou inválido");
    if(!valid(op.depth))add("DEPTH_INVALID","BLOCK","Profundidade do furo ausente ou inválida");
    if(!valid(piece.thickness))add("THICKNESS_INVALID","BLOCK","Espessura da peça ausente ou inválida");
    if(op.type==="THROUGH_HOLE")add("THROUGH_NOT_IMPLEMENTED","BLOCK",
      "Furo passante exige sintaxe própria e referência Z0/LL homologadas");
    if(op.type==="HOLE"||op.type==="DRILLING")add("GENERIC_HOLE_KIND","REVIEW",
      "Operação genérica interpretada como cega pelo piloto; confirmar o tipo de furação");
    if(valid(op.depth)&&valid(piece.thickness)&&kind==="BLIND"&&op.depth>=piece.thickness)
      add("THROUGH_DEPTH","BLOCK","Furação classificada como cega atravessa a espessura");
    if(operatorReported3mm) add("OPERATOR_REPORTED_3MM_TOOL","REVIEW",
      "Usuário informa broca Ø3 mm compatível na H100; verificar tipo real (cega/passante), posição Outfit, UL/LL, Z0 e simulação antes de produzir");
    if(operatorReported3mm && !slots.length) add("3MM_OUTFIT_POSITION_UNCONFIRMED","REVIEW",
      "Posição física da broca Ø3 mm no Outfit não comprovada; não inferir V ou T automaticamente");
    if(valid(op.diameter)&&!matching.length&&!operatorReported3mm)add("NO_LIBRARY_DRILL","BLOCK",
      `A biblioteca enviada não contém broca ${kind==="BLIND"?"cega":"passante"} Ø${op.diameter} mm. Verificar F4Toolbox atual`);
    if(matching.length&&!slots.length)add("NO_OUTFIT_SLOT","BLOCK",
      "Broca encontrada na biblioteca, mas não há posição correspondente no Outfit de referência; não exportar G81");
    if(matching.length&&slots.length)add("OUTFIT_NOT_VERIFIED","REVIEW",
      `Posições ${slots.map(s=>s.slot).join(", ")} são referências do Outfit, não confirmação de montagem`);
    if(valid(op.depth)&&matching.length) {
      const validLengths=matching.map(t=>t.usableLengthMm).filter((n):n is number=>typeof n==="number"&&Number.isFinite(n)&&n>0);
      if(!validLengths.length)add("UL_UNKNOWN","REVIEW",
        "Comprimento útil UL não informado ou zero: requer conferência física");
      else if(validLengths.every(ul=>op.depth!>ul+0.001))
        add("DEPTH_EXCEEDS_REFERENCE_UL","BLOCK",
          `Profundidade ${op.depth} mm supera o UL de referência (${Math.max(...validLengths)} mm)`);
    }
    if(!FORMAT4_DRILL_REFERENCE.z0Validated)add("Z0_UNVERIFIED","REVIEW",
      "Referência Z0/LL e a transformação para o Z do comando G81 não foram homologadas no F4Integrate");
    if(valid(op.diameter)&&valid(op.depth)&&op.face==="TOP"&&!matching.length&&!operatorReported3mm)
      add("TOOL_SELECTION_UNVERIFIED","REVIEW",
        "G81 não pode ser gerado sem ferramenta compatível identificada na biblioteca de referência");
  }
  return findings;
}
export function format4DrillFindingCounts(findings:readonly Format4DrillFinding[]) {
  return {
    blockedOperations:new Set(findings.filter(f=>f.severity==="BLOCK").map(f=>`${f.pieceId}| ${f.operationId}`)).size,
    reviewOperations:new Set(findings.filter(f=>f.severity==="REVIEW").map(f=>`${f.pieceId}| ${f.operationId}`)).size,
    noLibraryTool:new Set(findings.filter(f=>f.code==="NO_LIBRARY_DRILL").map(f=>`${f.pieceId}| ${f.operationId}`)).size,
  };
}
