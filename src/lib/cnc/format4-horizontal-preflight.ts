/** Pré-homologação SOMENTE documental de furações laterais F4Integrate.
 * Não há comando horizontal validado para profit H100 nas amostras existentes.
 * Nunca gera G81, transforma XYZ, escolhe ferramenta ou altera as operações.
 */
import type { CNCOperation, Piece } from "./types";

export type Format4HorizontalFaceStatus =
  | "LADO_IDENTIFICADO"
  | "LADO_AMBIGUO"
  | "FACE_CONFLITANTE"
  | "LADO_NAO_COMPROVADO";
export interface Format4HorizontalFinding {
  pieceCode: string;
  pieceId: string;
  operationId: string;
  operationType: CNCOperation["type"];
  faceInProject: CNCOperation["face"];
  rawRhexFace: string;
  lateralFace: "LEFT" | "RIGHT" | "";
  faceStatus: Format4HorizontalFaceStatus;
  jobIndex: number | null;
  jobIndexProof: "CONFERIDO_COM_RHEX" | "PRESENTE_SEM_CONFRONTO" | "AUSENTE";
  xLocalMm: number | null;
  yLocalMm: number | null;
  diameterMm: number | null;
  depthMm: number | null;
  geometryStatus: "DADOS_COMPLETOS_NAO_HOMOLOGADOS" | "GEOMETRIA_INCOMPLETA";
  sourceFile: string;
  requiredProofs: string;
  machineStatus: "BLOQUEADO_HORIZONTAL_SEM_HOMOLOGACAO";
}
export interface Format4HorizontalAudit {
  rows: Format4HorizontalFinding[];
  countIdentified: number;
  countAmbiguous: number;
  countConflicting: number;
  countWithoutSide: number;
}

const drillTypes = new Set<CNCOperation["type"]>(["HOLE", "BLIND_HOLE", "THROUGH_HOLE", "DRILLING"]);
function side(raw:unknown): "LEFT"|"RIGHT"|"" {
  const text = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  return text === "LEFT" || text === "RIGHT" ? text : "";
}
const isFiniteNumber = (value:number|null):value is number => value!==null && Number.isFinite(value);

export function auditFormat4HorizontalDrilling(pieces:readonly Piece[]):Format4HorizontalAudit {
  const rows:Format4HorizontalFinding[]=[];
  for(const piece of pieces) for(const op of piece.operations) {
    if(!drillTypes.has(op.type))continue;
    const rawFace=typeof op.metadata["rhexRawFace"]==="string" ? op.metadata["rhexRawFace"] : "";
    const rawSide=side(rawFace);
    const savedSide=side(op.metadata["rhexLateralFace"]);
    const ambiguous=op.metadata["f4gRhexAmbiguousLateral"]===true;
    const hasSide=Boolean(rawSide || savedSide || ambiguous);
    const sourceRhex=op.metadata["source"]==="rhex" || /\.rhex$/i.test(piece.origin.file);
    // Não classificar furação TOP não relacionada a RHEX como horizontal.
    if(!hasSide && (!sourceRhex || op.face==="TOP"))continue;
    const conflicting=Boolean(rawSide && savedSide && rawSide!==savedSide)
      || (op.face==="TOP" && Boolean(rawSide || savedSide));
    const lateralFace=conflicting ? "" : (rawSide || savedSide);
    const faceStatus:Format4HorizontalFaceStatus=conflicting?"FACE_CONFLITANTE"
      : ambiguous?"LADO_AMBIGUO":lateralFace?"LADO_IDENTIFICADO":"LADO_NAO_COMPROVADO";
    const jobIndex=typeof op.metadata["rhexJobIndex"]==="number"
      && Number.isInteger(op.metadata["rhexJobIndex"]) && op.metadata["rhexJobIndex"]>=0
        ? op.metadata["rhexJobIndex"] : null;
    const jobIndexProof=jobIndex===null?"AUSENTE"
      : op.metadata["f4gRhexIndexVerified"]===true?"CONFERIDO_COM_RHEX":"PRESENTE_SEM_CONFRONTO";
    const geometryComplete=isFiniteNumber(op.x) && isFiniteNumber(op.y)
      && isFiniteNumber(op.diameter) && op.diameter>0
      && isFiniteNumber(op.depth) && op.depth>0;
    const required=["F4G_ORIGINAL_DE_FURACAO_HORIZONTAL_ATIVA",
      "EIXOS_ORIGEM_SINAL_PROFUNDIDADE_LEFT_RIGHT",
      "UNIDADE_E_BROCA_HORIZONTAL_MONTADAS",
      "TOOLBOX_OUTFIT_UL_Z0_AVANCOS_VALIDADO",
      "SIMULACAO_F4INTEGRATE_E_TESTE_FISICO_H100"];
    if(faceStatus!=="LADO_IDENTIFICADO")required.unshift("COMPROVAR_LADO_E_INDICE_ORIGINAL_JOB_RHEX");
    if(jobIndexProof!=="CONFERIDO_COM_RHEX")required.unshift("CONFRONTAR_INDICE_ORIGINAL_COM_RHEX");
    if(!geometryComplete)required.unshift("COMPLETAR_GEOMETRIA_ORIGINAL");
    rows.push({
      pieceCode:piece.code,pieceId:piece.id,operationId:op.id,operationType:op.type,
      faceInProject:op.face,rawRhexFace:rawFace,lateralFace,faceStatus,
      jobIndex,jobIndexProof,xLocalMm:op.x,yLocalMm:op.y,
      diameterMm:op.diameter,depthMm:op.depth,
      geometryStatus:geometryComplete?"DADOS_COMPLETOS_NAO_HOMOLOGADOS":"GEOMETRIA_INCOMPLETA",
      sourceFile:typeof op.metadata["f4gRhexReferenceFile"]==="string"
        ? op.metadata["f4gRhexReferenceFile"] : piece.origin.file,
      requiredProofs:required.join(" | "),
      machineStatus:"BLOQUEADO_HORIZONTAL_SEM_HOMOLOGACAO",
    });
  }
  return {
    rows,
    countIdentified:rows.filter(r=>r.faceStatus==="LADO_IDENTIFICADO").length,
    countAmbiguous:rows.filter(r=>r.faceStatus==="LADO_AMBIGUO").length,
    countConflicting:rows.filter(r=>r.faceStatus==="FACE_CONFLITANTE").length,
    countWithoutSide:rows.filter(r=>r.faceStatus==="LADO_NAO_COMPROVADO").length,
  };
}
