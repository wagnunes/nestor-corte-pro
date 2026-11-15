/** Documentary study of every original THROUGH_HOLE; never a machining input. */
import type { Piece } from "./types";

export interface Format4ThroughStudyRow {
  sourceIndex: number;
  pieceId: string;
  pieceCode: string;
  material: string | null;
  operationId: string;
  face: string | null;
  sourceFace: string | null;
  lateralFace: string | null;
  diameterMm: number | null;
  thicknessMm: number | null;
  depthMm: number | null;
  x: number | null;
  y: number | null;
  status: "LIBERADO_PARA_ESTUDO_SEM_HOMOLOGACAO";
  warning: "NAO_LIBERADO_PARA_EXECUCAO";
  missingFields: string[];
}

const numeric = (value: number | null | undefined): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value : null;

/** One row per operation, not per quantity; no face filter or toolchain gate. */
export function auditFormat4ThroughStudy(pieces: readonly Piece[]): Format4ThroughStudyRow[] {
  return pieces.flatMap((piece, sourceIndex) => piece.operations
    .filter(operation => operation.type === "THROUGH_HOLE")
    .map(operation => {
      const fields = {
        material: text(piece.material),
        face: text(operation.face),
        diameterMm: numeric(operation.diameter),
        thicknessMm: numeric(piece.thickness),
        depthMm: numeric(operation.depth),
        x: numeric(operation.x),
        y: numeric(operation.y),
      };
      const missingFields = Object.entries(fields)
        .filter(([, value]) => value === null).map(([key]) => key);
      if (fields.face === "unknown") missingFields.push("face");
      if (!piece.id) missingFields.push("pieceId");
      if (!piece.code) missingFields.push("pieceCode");
      if (!operation.id) missingFields.push("operationId");
      return {
        sourceIndex, pieceId: piece.id, pieceCode: piece.code,
        operationId: operation.id, ...fields,
        sourceFace: text(operation.metadata["rhexRawFace"]),
        lateralFace: text(operation.metadata["rhexLateralFace"]),
        status: "LIBERADO_PARA_ESTUDO_SEM_HOMOLOGACAO" as const,
        warning: "NAO_LIBERADO_PARA_EXECUCAO" as const,
        missingFields,
      };
    }));
}

const csvCell = (value: string | number | null) =>
  `"${String(value ?? "NAO INFORMADO").replace(/"/g, '""')}"`;
export function format4ThroughStudyCsv(rows: readonly Format4ThroughStudyRow[]): string {
  return [
    "indice_peca;id_peca;codigo;material;id_operacao;face;face_origem;face_lateral_origem;diametro_mm;espessura_mm;profundidade_mm;x_original_mm;y_original_mm;status;aviso;campos_ausentes",
    ...rows.map(row => [
      row.sourceIndex + 1, row.pieceId, row.pieceCode, row.material,
      row.operationId, row.face, row.sourceFace, row.lateralFace,
      row.diameterMm, row.thicknessMm, row.depthMm, row.x, row.y,
      row.status, row.warning, row.missingFields.join(","),
    ].map(csvCell).join(";")),
  ].join("\r\n");
}

export function format4ThroughStudySummaryCsv(rows: readonly Format4ThroughStudyRow[]): string {
  const groups = new Map<string, { diameter: number | null; face: string | null; count: number }>();
  for (const row of rows) {
    const key = JSON.stringify([row.diameterMm, row.face]);
    const group = groups.get(key);
    if (group) group.count++;
    else groups.set(key, { diameter: row.diameterMm, face: row.face, count: 1 });
  }
  return [
    "diametro_mm;face;total_operacoes;status;aviso",
    ...[...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, group]) => [
      group.diameter, group.face, group.count,
      "LIBERADO_PARA_ESTUDO_SEM_HOMOLOGACAO", "NAO_LIBERADO_PARA_EXECUCAO",
    ].map(csvCell).join(";")),
    ["TODOS", "TODAS", rows.length, "LIBERADO_PARA_ESTUDO_SEM_HOMOLOGACAO",
      "NAO_LIBERADO_PARA_EXECUCAO"].map(csvCell).join(";"),
  ].join("\r\n");
}