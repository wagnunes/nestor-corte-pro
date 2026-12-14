/**
 * Regra única para liberar arquivos de fabricação.
 * Chamadas de interface e exportadores devem consultar a mesma função.
 * Nenhum erro CRITICAL/ERROR, peça perdida ou nesting desatualizado pode liberar CNC/DXF.
 */
import { analyzeFullPlanDxfDepth, isLargeHoleCut, throughCutDepth } from "./dxf";
import { validateProject } from "./validation";
import type { AuditReport, NestedSheet, NestingResult, Piece, ProjectSettings, Tool } from "./types";

export interface ManufacturingBlocker {
  code: string;
  message: string;
  pieceId?: string;
  pieceCode?: string;
  operationId?: string;
  sheetIndex?: number;
}

export interface ManufacturingGateInput {
  pieces: Piece[];
  settings: ProjectSettings;
  tools?: Tool[];
  nesting: NestingResult | null;
  nestingStale?: boolean;
  audit?: AuditReport | null;
  ocrBlocked?: boolean;
  requireDxfDepths?: boolean;
  /** Uma chapa contém apenas parte das cópias de uma peça; não exige quantidade do projeto completo. */
  verifyQuantities?: boolean;
}

export interface ManufacturingGate {
  canExport: boolean;
  blockers: ManufacturingBlocker[];
}

export function evaluateManufacturingGate(input: ManufacturingGateInput): ManufacturingGate {
  const { pieces, settings, nesting } = input;
  const blockers: ManufacturingBlocker[] = [];
  const add = (code: string, message: string, location?: Omit<ManufacturingBlocker, "code" | "message">) => {
    blockers.push({ code, message, ...location });
  };

  if (!nesting || nesting.sheets.length === 0) add("NESTING_MISSING", "Execute o nesting antes da exportação de fabricação.");
  if (input.nestingStale) add("NESTING_STALE", "O nesting está desatualizado: reprocesse antes de exportar.");
  if (input.ocrBlocked) add("OCR_BLOCKED", "A conferência de dimensões após OCR identificou inconsistências críticas.");
  if (input.audit?.critical) add("AUDIT_LOSS", "A auditoria identificou perda de peças ou operações entre importação e processamento.");

  const validation = validateProject(pieces, settings, input.tools ?? [], nesting);
  for (const issue of validation.issues) {
    if (issue.severity === "CRITICAL" || issue.severity === "ERROR") {
      const { code, message, id, severity, ...location } = issue;
      add(code, message, location);
    }
  }

  // A rotina de recorte para furos > Ø35 converte a usinagem em corte passante.
  // Até haver uma regra explícita para rebaixos grandes, não permitir perda silenciosa de profundidade.
  for (const piece of pieces) {
    const full = throughCutDepth(piece, settings);
    for (const op of piece.operations) {
      if (isLargeHoleCut(op) && op.depth !== null && full !== null && op.depth < full - 0.01) {
        add("PARTIAL_HOLE_AS_THROUGH_CUT", "Peça " + piece.code + ": furo Ø" + op.diameter +
          " mm com profundidade " + op.depth + " mm seria convertido em recorte passante.",
          { pieceId: piece.id, pieceCode: piece.code, operationId: op.id });
      }
    }
  }

  if (nesting) {
    for (const item of nesting.unplaced) {
      add("UNPLACED_PIECES", `Peça ${item.code} sem posicionamento. ${item.reason}`, { pieceId: item.pieceId, pieceCode: item.code });
    }
    const byId = new Map(pieces.map((p) => [p.id, p]));
    const placed = new Map<string, number>();
    const seenInstances = new Set<string>();
    let actualCount = 0;
    for (const sheet of nesting.sheets) {
      for (const item of sheet.items) {
        actualCount++;
        const location = { pieceId: item.pieceId, pieceCode: item.code, sheetIndex: sheet.index };
        if (!byId.has(item.pieceId)) add("PIECE_NOT_FOUND", "Peça " + item.code + " foi posicionada mas não existe no projeto.", location);
        if (seenInstances.has(item.instanceId)) add("INSTANCE_DUPLICATED", "Instância duplicada no nesting: " + item.instanceId, location);
        seenInstances.add(item.instanceId);
        placed.set(item.pieceId, (placed.get(item.pieceId) ?? 0) + 1);
        if (![item.x, item.y, item.width, item.height].every(Number.isFinite) || item.width <= 0 || item.height <= 0) {
          add("PLACEMENT_INVALID", "Posição ou dimensões inválidas da peça " + item.code + ".", location);
        }
      }
    }
    if (nesting.totalPieces !== actualCount) add("TOTAL_MISMATCH", "Quantidade total do nesting difere das peças posicionadas.");
    if (input.verifyQuantities !== false) {
      for (const piece of pieces) {
        if (!Number.isFinite(piece.quantity) || piece.quantity <= 0 || !Number.isInteger(piece.quantity)) {
          add("QUANTITY_INVALID", "Quantidade inválida na peça " + piece.code + ".", { pieceId: piece.id, pieceCode: piece.code });
        } else if ((placed.get(piece.id) ?? 0) !== piece.quantity) {
          add("QUANTITY_MISMATCH", "Peça " + piece.code + ": esperado " + piece.quantity +
            " cópia(s), mas " + (placed.get(piece.id) ?? 0) + " foram posicionadas.", { pieceId: piece.id, pieceCode: piece.code });
        }
      }
    }
    if (input.requireDxfDepths) {
      if (settings.cutDepthMode === "OPERATOR" &&
        !(settings.operatorCutDepth !== null && settings.operatorCutDepth !== undefined &&
          Number.isFinite(settings.operatorCutDepth) && settings.operatorCutDepth > 0)) {
        add("CUT_DEPTH_MISSING", "Profundidade de corte total não informada pelo operador.");
      }
      const preview = analyzeFullPlanDxfDepth(nesting.sheets, pieces, settings);
      for (const op of preview.missingDepthOperations) {
        add("OP_DEPTH_MISSING", "Peça " + op.pieceCode + ": operação " + op.operationId + " sem profundidade no DXF.");
      }
      if (settings.cutDepthMode !== "OPERATOR") {
        for (const piece of pieces) {
          if (!(piece.thickness !== null && Number.isFinite(piece.thickness) && piece.thickness > 0)) {
            add("THICKNESS_MISSING", "Peça " + piece.code + ": espessura não definida para o corte total.");
          }
        }
      }
    }
  }
  return { canExport: blockers.length === 0, blockers };
}

/** Verificação local do exportador: valida a chapa mesmo sem passar pela tela CNC. */
export function evaluateSheetManufacturingGate(
  sheet: NestedSheet, pieces: Piece[], settings: ProjectSettings,
): ManufacturingGate {
  const ids = new Set(sheet.items.map((item) => item.pieceId));
  const scoped = pieces.filter((piece) => ids.has(piece.id));
  return evaluateManufacturingGate({
    pieces: scoped,
    settings: { ...settings, sheet: { ...settings.sheet, width: sheet.width, height: sheet.height, thickness: sheet.thickness } },
    nesting: {
      sheets: [sheet],
      unplaced: [],
      totalPieces: sheet.items.length,
      averageUtilization: sheet.utilization,
      createdAt: "",
    },
    verifyQuantities: false,
  });
}
