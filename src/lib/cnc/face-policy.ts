/**
 * Política CNC de faces — etapa E1: seleção, rastreabilidade e aprovação por chapa.
 *
 * Atenção: seleção de BOTTOM não implica autorização de corte. A transformação
 * física da chapa depende de homologação da máquina e permanece bloqueada
 * até a implementação do módulo de virada (E2).
 */
import { isSourceContourOperation } from "./contour-operations";
import type { CNCOperation, Face, NestedSheet, Piece, ProjectSettings } from "./types";

export type MachiningFace = Extract<Face, "TOP" | "BOTTOM">;
export type SecondaryFacePolicy = "FABRICAR_POSTERIORMENTE" | "DESCARTAR_DA_FABRICACAO";
export type FaceSelectionMode = "MAIOR_QUANTIDADE" | "MANUAL_POR_CHAPA";
export type SecondaryOperationState = "PENDENTE_SEGUNDA_USINAGEM" | "DISPENSADA_POR_DECISAO";

export interface FaceSheetApproval {
  /** Cópia do contexto assinado, inclui CNC, materiais, posição, rotações e operações. */
  fingerprint: string;
  selectedFace: MachiningFace;
  policy: SecondaryFacePolicy;
  operator: string;
  reason: string;
  physicalSideConfirmed: boolean;
  fixturesConfirmed: boolean;
  approvedAt: string;
}

export interface FaceMachiningSettings {
  secondaryPolicy: SecondaryFacePolicy;
  selectionMode: FaceSelectionMode;
  selectedFaceBySheet: Record<string, MachiningFace>;
  approvals: Record<string, FaceSheetApproval>;
}

export const DEFAULT_FACE_MACHINING: FaceMachiningSettings = {
  secondaryPolicy: "FABRICAR_POSTERIORMENTE",
  selectionMode: "MAIOR_QUANTIDADE",
  selectedFaceBySheet: {},
  approvals: {},
};

/**
 * A mesma chapa pode mudar de posição ou índice após reprocessamento.
 * Material, espessura, número por material e IDs das instâncias identificam
 * a seleção; posição e operações entram separadamente no fingerprint.
 */
export function faceSheetKey(sheet: NestedSheet): string {
  return JSON.stringify([
    sheet.material ?? "",
    sheet.thickness,
    sheet.materialIndex ?? sheet.index,
    ...sheet.items.map((item) => item.instanceId).sort(),
  ]);
}

export function faceSpecificOperation(op: CNCOperation): boolean {
  return !isSourceContourOperation(op) && op.type !== "REFERENCE";
}

export interface FaceOperationRecord {
  instanceId: string;
  pieceId: string;
  pieceCode: string;
  operationId: string;
  face: Face;
  type: CNCOperation["type"];
  depth: number | null;
  status?: SecondaryOperationState;
}

export interface SheetFaceSummary {
  topCount: number;
  bottomCount: number;
  unknownCount: number;
  suggestedFace: MachiningFace | null;
  selectedFace: MachiningFace | null;
  active: FaceOperationRecord[];
  secondary: FaceOperationRecord[];
  unknown: FaceOperationRecord[];
  all: FaceOperationRecord[];
}

export function summarizeSheetFaces(
  sheet: NestedSheet, pieces: Piece[], settings?: FaceMachiningSettings,
): SheetFaceSummary {
  const byId = new Map(pieces.map((piece) => [piece.id, piece]));
  const all: FaceOperationRecord[] = [];
  for (const item of sheet.items) {
    const piece = byId.get(item.pieceId);
    if (!piece) continue;
    for (const op of piece.operations) {
      if (!faceSpecificOperation(op)) continue;
      all.push({
        instanceId: item.instanceId, pieceId: piece.id, pieceCode: piece.code,
        operationId: op.id, face: op.face, type: op.type, depth: op.depth,
      });
    }
  }
  const topCount = all.filter((op) => op.face === "TOP").length;
  const bottomCount = all.filter((op) => op.face === "BOTTOM").length;
  const unknownCount = all.filter((op) => op.face === "unknown").length;
  const suggestedFace: MachiningFace | null = topCount > bottomCount ? "TOP"
    : bottomCount > topCount ? "BOTTOM"
    : topCount === 0 && bottomCount === 0 ? "TOP" : null;
  const key = faceSheetKey(sheet);
  const explicit = settings?.selectedFaceBySheet?.[key];
  const selectedFace = explicit ?? (settings?.selectionMode === "MANUAL_POR_CHAPA" ? null : suggestedFace);
  const secondary = all.filter((op) => op.face !== "unknown" && op.face !== selectedFace);
  return {
    topCount, bottomCount, unknownCount, suggestedFace, selectedFace,
    all,
    active: all.filter((op) => op.face === selectedFace),
    secondary: secondary.map((op) => ({
      ...op,
      status: settings?.secondaryPolicy === "DESCARTAR_DA_FABRICACAO"
        ? "DISPENSADA_POR_DECISAO" : "PENDENTE_SEGUNDA_USINAGEM",
    })),
    unknown: all.filter((op) => op.face === "unknown"),
  };
}

/**
 * Fingerprint exato (não apenas hash curto sujeito a colisões).
 * A aprovação só vale para a MESMA configuração e dados usados na simulação.
 * Campo approvals é excluído para que registrar o aceite não altere sua assinatura.
 */
export function faceApprovalFingerprint(
  sheet: NestedSheet, pieces: Piece[], settings: ProjectSettings,
): string {
  const byId = new Map(pieces.map((piece) => [piece.id, piece]));
  const policy = settings.faceMachining;
  return JSON.stringify({
    schema: 1,
    sheet: { ...sheet, items: [...sheet.items].sort((a, b) => a.instanceId.localeCompare(b.instanceId)) },
    pieces: [...new Set(sheet.items.map((item) => item.pieceId))].sort()
      .map((id) => byId.get(id) ?? { missing: id }),
    geometry: {
      sheet: settings.sheet, unit: settings.unit, origin: settings.origin,
      cutDepthMode: settings.cutDepthMode, operatorCutDepth: settings.operatorCutDepth,
      cnc: settings.cnc, grainMandatory: settings.grainMandatory,
    },
    facePolicy: {
      secondaryPolicy: policy?.secondaryPolicy,
      selectionMode: policy?.selectionMode,
      selectedFace: policy?.selectedFaceBySheet?.[faceSheetKey(sheet)],
    },
  });
}

export function approvedSheetFace(
  sheet: NestedSheet, pieces: Piece[], settings: ProjectSettings,
): FaceSheetApproval | null {
  const policy = settings.faceMachining;
  if (!policy) return null;
  const approval = policy.approvals?.[faceSheetKey(sheet)];
  const summary = summarizeSheetFaces(sheet, pieces, policy);
  if (!approval || !summary.selectedFace ||
      !approval.physicalSideConfirmed || !approval.fixturesConfirmed ||
      approval.selectedFace !== summary.selectedFace ||
      approval.policy !== policy.secondaryPolicy ||
      !approval.operator.trim() ||
      (summary.suggestedFace !== null && summary.selectedFace !== summary.suggestedFace && approval.reason.trim().length < 8) ||
      (policy.secondaryPolicy === "DESCARTAR_DA_FABRICACAO" && summary.secondary.length > 0 &&
        approval.reason.trim().length < 8) ||
      approval.fingerprint !== faceApprovalFingerprint(sheet, pieces, settings)) return null;
  return approval;
}

export function hasMixedFaceOperations(sheet: NestedSheet, pieces: Piece[]): boolean {
  const s = summarizeSheetFaces(sheet, pieces);
  return s.bottomCount > 0 || s.unknownCount > 0;
}

export interface FaceMachiningAudit {
  version: 1;
  sheetKey: string;
  sheetIndex: number;
  activeFace: MachiningFace | null;
  secondaryPolicy: SecondaryFacePolicy;
  operator: string | null;
  approvedAt: string | null;
  reason: string;
  approved: boolean;
  counts: { top: number; bottom: number; unknown: number; active: number; secondary: number };
  activeOperations: FaceOperationRecord[];
  secondaryOperations: FaceOperationRecord[];
  unknownOperations: FaceOperationRecord[];
  /** Referência visual abreviada, não substitui a assinatura exata para segurança. */
  contextReference: string;
}

function diagnosticReference(snapshot: string): string {
  let hash = 2166136261;
  for (let i = 0; i < snapshot.length; i++) {
    hash = Math.imul(hash ^ snapshot.charCodeAt(i), 16777619);
  }
  return `fnv32-${(hash >>> 0).toString(16).padStart(8, "0")}-${snapshot.length}`;
}

export function createFaceMachiningAudit(
  sheet: NestedSheet, pieces: Piece[], settings: ProjectSettings,
): FaceMachiningAudit | null {
  const policy = settings.faceMachining;
  if (!policy) return null;
  const summary = summarizeSheetFaces(sheet, pieces, policy);
  const approval = approvedSheetFace(sheet, pieces, settings);
  return {
    version: 1,
    sheetKey: faceSheetKey(sheet),
    sheetIndex: sheet.index,
    activeFace: summary.selectedFace,
    secondaryPolicy: policy.secondaryPolicy,
    operator: approval?.operator ?? null,
    approvedAt: approval?.approvedAt ?? null,
    reason: approval?.reason ?? "",
    approved: !!approval,
    counts: {
      top: summary.topCount, bottom: summary.bottomCount, unknown: summary.unknownCount,
      active: summary.active.length, secondary: summary.secondary.length,
    },
    activeOperations: summary.active,
    secondaryOperations: summary.secondary,
    unknownOperations: summary.unknown,
    contextReference: diagnosticReference(faceApprovalFingerprint(sheet, pieces, settings)),
  };
}

/** Aplica a lista de operações da face ativa sem modificar nem excluir a origem. */
export function filterActiveFacePieces(pieces: Piece[], face: MachiningFace): Piece[] {
  return pieces.map((piece) => ({
    ...piece,
    operations: piece.operations.filter(
      (op) => isSourceContourOperation(op) || !faceSpecificOperation(op) || op.face === face,
    ),
  }));
}
