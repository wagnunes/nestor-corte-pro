import { decodePoints } from "./geometry";
import type { Piece } from "./types";

/** Conversão manual e reversível de percurso F4G em perfil da peça.
 * O perfil é usado pelo nesting e pelo único corte externo automático.
 * Operações marcadas contour=true são ignoradas como corte adicional no TAP.
 */
export function switchF4gContourRole(piece: Piece, operationId: string, target: "INNER_CUT" | "OUTER_CUT"): Partial<Piece> {
  const op = piece.operations.find(o => o.id === operationId);
  if (!op || op.metadata?.['source'] !== "f4g" || !["INNER_CUT", "OUTER_CUT"].includes(op.type))
    throw new Error("Apenas percursos F4G internos/externos podem ser convertidos.");
  if (op.type === target) return {};
  const others = piece.operations.filter(o => o.id !== operationId && o.metadata?.['manualOuter'] === true);
  if (others.length) throw new Error("Esta peça já possui outro contorno externo escolhido manualmente.");
  if (target === "OUTER_CUT") {
    const points = decodePoints(op.metadata?.['points']);
    if (points.length < 3 || !points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)))
      throw new Error("O contorno não possui pontos válidos para conversão.");
    if (piece.width === null || piece.height === null) throw new Error("Dimensões da peça ausentes.");
    const tolerance = 0.05;
    if (points.some(p => p.x < -tolerance || p.y < -tolerance || p.x > piece.width! + tolerance || p.y > piece.height! + tolerance))
      throw new Error("O contorno excede as dimensões da peça. Revise a importação F4G antes da conversão.");
    const area = Math.abs(points.reduce((a,p,i) => { const q=points[(i+1)%points.length]!;return a+p.x*q.y-q.x*p.y;},0))/2;
    if (area < 1) throw new Error("Contorno sem área útil.");
    const priorContour = piece.contour ? JSON.stringify(piece.contour) : "";
    return {
      contour: points,
      operations: piece.operations.map(o => o.id === operationId
        ? {...o, type:"OUTER_CUT", metadata:{...o.metadata, contour:true, manualOuter:true, previousContour:priorContour}}
        : o),
    };
  }
  if (op.metadata?.['manualOuter'] !== true) throw new Error("Somente contornos convertidos manualmente podem ser revertidos.");
  const original = op.metadata['previousContour'];
  const previous = typeof original === "string" && original ? JSON.parse(original) : null;
  return {
    contour: previous,
    operations: piece.operations.map(o => o.id === operationId ? {
      ...o, type:"INNER_CUT",
      metadata: Object.fromEntries(Object.entries(o.metadata).filter(([k])=>!["contour","manualOuter","previousContour"].includes(k))),
    } : o),
  };
}
