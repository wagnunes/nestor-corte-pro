/** Auditoria documental das operações passantes Ø3 mm, sem autorização de fabricação. */
import type { Format4DrillFinding } from "./format4-drill-validator";

export interface Format4Through3mmReview {
  pieceCode: string;
  operationId: string;
  face: string;
  diameterMm: number;
  depthMm: number | null;
  status: "NAO_HOMOLOGADO";
  pending: string;
}

export function reviewFormat4Through3mm(findings: readonly Format4DrillFinding[]): Format4Through3mmReview[] {
  const unique = new Map<string,Format4Through3mmReview>();
  for (const f of findings) {
    if (f.kind !== "THROUGH" || f.diameterMm === null || Math.abs(f.diameterMm - 3) > 0.001) continue;
    const key = JSON.stringify([f.pieceId,f.operationId]);
    if (!unique.has(key)) unique.set(key,{
      pieceCode:f.pieceCode,operationId:f.operationId,face:f.face,diameterMm:3,
      depthMm:f.depthMm,status:"NAO_HOMOLOGADO",
      pending:"Broca Ø3 informada como disponível: comprovar tipo passante, UL/LL, posição Outfit, Z0 e comando F4G original correspondente; sem liberação de máquina",
    });
  }
  return [...unique.values()];
}
