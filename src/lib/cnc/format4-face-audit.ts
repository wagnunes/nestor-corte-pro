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
  status: "FACE_NAO_HOMOLOGADA" | "FACE_LATERAL_SEM_POS_PROCESSADOR";
  nextAction: string;
}

const drillTypes = new Set(["HOLE","DRILLING","BLIND_HOLE","THROUGH_HOLE"]);

export function auditFormat4UnconfirmedFaces(pieces: readonly Piece[]): Format4FaceReview[] {
  const rows: Format4FaceReview[] = [];
  for (const piece of pieces) for (const operation of piece.operations) {
    if (!drillTypes.has(operation.type) || operation.face === "TOP") continue;
    const value = (key: string): string => {
      const v = operation.metadata[key];
      return v === undefined || v === null ? "" : String(v);
    };
    const line = operation.metadata["line"];
    rows.push({
      pieceCode:piece.code,pieceId:piece.id,operationId:operation.id,
      operationType:operation.type,reportedFace:operation.face,
      rawRhexFace:value("rhexRawFace"),lateralFace:value("rhexLateralFace"),rhexJobIndex:typeof operation.metadata["rhexJobIndex"]==="number" ? operation.metadata["rhexJobIndex"] as number : null,
      xMm:operation.x,yMm:operation.y,diameterMm:operation.diameter,depthMm:operation.depth,
      sourceFile:piece.origin.file,sourceLine:typeof line === "number" ? line : piece.origin.line,
      rawG81:value("format4RawG81"),zExpression:value("format4ZExpression"),
      g81Modifier:value("format4G81Modifier"),
      status:operation.metadata["rhexLateralFace"]==="LEFT" || operation.metadata["rhexLateralFace"]==="RIGHT"
        ? "FACE_LATERAL_SEM_POS_PROCESSADOR" : "FACE_NAO_HOMOLOGADA",
      nextAction:operation.metadata["rhexLateralFace"]==="LEFT" || operation.metadata["rhexLateralFace"]==="RIGHT"
        ? "Furo lateral declarado no RHEX: validar sistema de eixos e pós-processador horizontal Felder; não gerar G81 vertical"
        : "Confirmar face real e referencial de coordenadas no F4Integrate; não converter automaticamente para TOP",
    });
  }
  return rows;
}
