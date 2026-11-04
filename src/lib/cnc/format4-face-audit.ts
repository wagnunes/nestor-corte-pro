/** Auditoria informativa das faces não homologadas no perfil F4Integrate.
 * A face nunca é inferida de X/Y, Z, Angle, rótulo ou orientação do nesting.
 */
import type { Piece } from "./types";

export interface Format4FaceReview {
  pieceCode: string;
  pieceId: string;
  operationId: string;
  operationType: string;
  reportedFace: string;
  rawRhexFace: string;
  lateralFace: string;
  originEvidence: "RHEX_FACE_EXPLICITA" | "RHEX_FACE_AUSENTE_NOS_DADOS" | "DADOS_DE_OUTRA_ORIGEM" | "RHEX_FACE_CONFLITANTE" | "RHEX_FACE_NAO_RECONHECIDA" | "RHEX_FACE_LATERAL_AMBIGUA";
  rhexJobIndex: number | null;
  xMm: number | null;
  yMm: number | null;
  diameterMm: number | null;
  depthMm: number | null;
  sourceFile: string;
  sourceLine: number | null;
  rawG81: string;
  zExpression: string;
  g81Modifier: string;
  status: "FACE_NAO_HOMOLOGADA" | "FACE_LATERAL_SEM_POS_PROCESSADOR" | "FACE_ORIGINAL_NAO_DISPONIVEL" | "FACE_ORIGINAL_CONFLITANTE" | "FACE_LATERAL_AMBIGUA";
  nextAction: string;
}

const drillTypes = new Set(["HOLE","DRILLING","BLIND_HOLE","THROUGH_HOLE"]);

/** Reconhecimento DOCUMENTAL exclusivo do F4Integrate.
 * Nunca modifica a operação compartilhada com DXF, TAP, PDF, nesting ou etiquetas.
 */
const explicitLateral = (raw:string): "LEFT"|"RIGHT"|"" => {
  const face=raw.trim().toUpperCase();
  return face==="LEFT" || face==="RIGHT" ? face : "";
};


export function auditFormat4UnconfirmedFaces(pieces: readonly Piece[]): Format4FaceReview[] {
  const rows: Format4FaceReview[] = [];
  for (const piece of pieces) for (const operation of piece.operations) {
    if (!drillTypes.has(operation.type)) continue;
    // A operação TOP com metadado lateral contraditório também deve ser auditada.
    const hasSideEvidence = operation.metadata["f4gRhexAmbiguousLateral"]===true
      || ["LEFT","RIGHT"].includes(String(operation.metadata["rhexRawFace"] ?? "").trim().toUpperCase())
      || ["LEFT","RIGHT"].includes(String(operation.metadata["rhexLateralFace"] ?? "").toUpperCase());
    if (operation.face === "TOP" && !hasSideEvidence) continue;
    const value = (key: string): string => {
      const v = operation.metadata[key];
      return v === undefined || v === null ? "" : String(v);
    };
    const line = operation.metadata["line"];
    const rawFace=value("rhexRawFace");
    const savedFace=value("rhexLateralFace").toUpperCase();
    const declaredLateral=explicitLateral(rawFace);
    const storedLateral=savedFace==="LEFT" || savedFace==="RIGHT" ? savedFace : "";
    const ambiguousLateral=operation.metadata["f4gRhexAmbiguousLateral"]===true;
    const conflicting=Boolean((declaredLateral && storedLateral && declaredLateral!==storedLateral)
      || (operation.face==="TOP" && (declaredLateral || storedLateral)));
    const lateralFace=conflicting?"":(declaredLateral || storedLateral);
    const fromRhex=operation.metadata["source"]==="rhex" || /\\.rhex$/i.test(piece.origin.file);
    const originEvidence: Format4FaceReview["originEvidence"]=conflicting?"RHEX_FACE_CONFLITANTE"
      : ambiguousLateral?"RHEX_FACE_LATERAL_AMBIGUA"
      : lateralFace?"RHEX_FACE_EXPLICITA"
      : fromRhex && !rawFace?"RHEX_FACE_AUSENTE_NOS_DADOS"
      : fromRhex?"RHEX_FACE_NAO_RECONHECIDA":"DADOS_DE_OUTRA_ORIGEM";
    const status: Format4FaceReview["status"]=conflicting?"FACE_ORIGINAL_CONFLITANTE"
      : ambiguousLateral?"FACE_LATERAL_AMBIGUA"
      : lateralFace?"FACE_LATERAL_SEM_POS_PROCESSADOR"
      : originEvidence==="RHEX_FACE_AUSENTE_NOS_DADOS"?"FACE_ORIGINAL_NAO_DISPONIVEL":"FACE_NAO_HOMOLOGADA";
    rows.push({
      pieceCode:piece.code,pieceId:piece.id,operationId:operation.id,
      operationType:operation.type,reportedFace:operation.face,
      rawRhexFace:rawFace,lateralFace,originEvidence,rhexJobIndex:typeof operation.metadata["rhexJobIndex"]==="number" ? operation.metadata["rhexJobIndex"] as number : null,
      xMm:operation.x,yMm:operation.y,diameterMm:operation.diameter,depthMm:operation.depth,
      sourceFile:piece.origin.file,sourceLine:typeof line === "number" ? line : piece.origin.line,
      rawG81:value("format4RawG81"),zExpression:value("format4ZExpression"),
      g81Modifier:value("format4G81Modifier"),status,
      nextAction:conflicting
        ? "Metadados de face RHEX contraditórios; verificar arquivo original e não exportar operação"
        : ambiguousLateral
          ? "Candidatas Left e Right indistinguíveis: exigir índice Job original comprovado; não confirmar TOP nem gerar G81"
        : lateralFace
          ? "Furo lateral declarado no RHEX: validar sistema de eixos e pós-processador horizontal Felder; não gerar G81 vertical"
          : originEvidence==="RHEX_FACE_AUSENTE_NOS_DADOS"
            ? "Face original RHEX ausente nas peças atualmente carregadas; reimportar a origem antes de gerar novo pacote F4Integrate"
            : "Confirmar face real e referencial de coordenadas no F4Integrate; não converter automaticamente para TOP",
    });
  }
  return rows;
}
