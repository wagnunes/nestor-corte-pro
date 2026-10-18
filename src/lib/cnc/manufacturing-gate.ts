/**
 * Regra única para liberar arquivos de fabricação.
 * Chamadas de interface e exportadores devem consultar a mesma função.
 * Nenhum erro CRITICAL/ERROR, peça perdida ou nesting desatualizado pode liberar CNC/DXF.
 */
import { analyzeFullPlanDxfDepth, isLargeHoleCut, throughCutDepth } from "./dxf";
import { validateProject } from "./validation";
import { machiningFaceAPieces } from "./active-face";
import type { AuditReport, NestedSheet, NestingResult, Piece, ProjectSettings, Tool } from "./types";

export interface ManufacturingBlocker {
  code: string;
  message: string;
}

export interface ManufacturingGateInput {
  pieces: Piece[];
  settings: ProjectSettings;
  tools?: Tool[];
  nesting: NestingResult | null;
  nestingStale?: boolean;
  audit?: AuditReport | null;
  ocrBlocked?: boolean | undefined;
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
  const add = (code: string, message: string) => { blockers.push({ code, message }); };

  if (!nesting || nesting.sheets.length === 0) add("NESTING_MISSING", "Execute o nesting antes da exportação de fabricação.");
  if (input.nestingStale) add("NESTING_STALE", "O nesting está desatualizado: reprocesse antes de exportar.");
  if (input.ocrBlocked) add("OCR_BLOCKED", "A conferência de dimensões após OCR identificou inconsistências críticas.");
  if (input.audit?.critical) add("AUDIT_LOSS", "A auditoria identificou perda de peças ou operações entre importação e processamento.");

  // Validar operações da Face A sem deixar problemas exclusivos da Face B bloquear a fabricação.
  const faceAPieces = machiningFaceAPieces(pieces);
  const validation = validateProject(faceAPieces, settings, input.tools ?? [], nesting);
  for (const issue of validation.issues) {
    if (issue.severity === "CRITICAL" || issue.severity === "ERROR") add(issue.code, issue.message);
  }

  // Regra de furos Ø>35: cegos são pockets; passantes exigem profundidade real.
  for (const piece of faceAPieces) {
    for (const op of piece.operations) {
      if (!isLargeHoleCut(op)) continue;
      if (op.depth === null || !Number.isFinite(op.depth) || op.depth <= 0 ||
          piece.thickness === null || !Number.isFinite(piece.thickness) || piece.thickness <= 0) {
        add("LARGE_HOLE_DEPTH_MISSING", "Peça " + piece.code + ": furo grande sem profundidade/espessura confiável.");
        continue;
      }
      const through = op.depth >= piece.thickness - 0.01;
      if (op.type === "THROUGH_HOLE" && !through) add("THROUGH_HOLE_SHALLOW", "Peça " + piece.code + ": furo passante com profundidade insuficiente.");
      if (op.type === "BLIND_HOLE" && through) add("BLIND_HOLE_THROUGH", "Peça " + piece.code + ": furo cego com profundidade passante.");
    }
  }

  if (nesting) {
    if (nesting.unplaced.length) {
      add("UNPLACED_PIECES", String(nesting.unplaced.length) + " peça(s) não posicionada(s) no nesting.");
    }
    const byId = new Map(pieces.map((p) => [p.id, p]));
    const placed = new Map<string, number>();
    const seenInstances = new Set<string>();
    let actualCount = 0;
    for (const sheet of nesting.sheets) {
      for (const item of sheet.items) {
        actualCount++;
        if (!byId.has(item.pieceId)) add("PIECE_NOT_FOUND", "Peça " + item.code + " foi posicionada mas não existe no projeto.");
        if (seenInstances.has(item.instanceId)) add("INSTANCE_DUPLICATED", "Instância duplicada no nesting: " + item.instanceId);
        seenInstances.add(item.instanceId);
        placed.set(item.pieceId, (placed.get(item.pieceId) ?? 0) + 1);
        if (![item.x, item.y, item.width, item.height].every(Number.isFinite) || item.width <= 0 || item.height <= 0) {
          add("PLACEMENT_INVALID", "Posição ou dimensões inválidas da peça " + item.code + ".");
        }
      }
    }
    if (nesting.totalPieces !== actualCount) add("TOTAL_MISMATCH", "Quantidade total do nesting difere das peças posicionadas.");
    if (input.verifyQuantities !== false) {
      for (const piece of pieces) {
        if (!Number.isFinite(piece.quantity) || piece.quantity <= 0 || !Number.isInteger(piece.quantity)) {
          add("QUANTITY_INVALID", "Quantidade inválida na peça " + piece.code + ".");
        } else if ((placed.get(piece.id) ?? 0) !== piece.quantity) {
          add("QUANTITY_MISMATCH", "Peça " + piece.code + ": esperado " + piece.quantity +
            " cópia(s), mas " + (placed.get(piece.id) ?? 0) + " foram posicionadas.");
        }
      }
    }
    if (input.requireDxfDepths) {
      if (settings.cutDepthMode === "OPERATOR" &&
        !(settings.operatorCutDepth !== null && settings.operatorCutDepth !== undefined &&
          Number.isFinite(settings.operatorCutDepth) && settings.operatorCutDepth > 0)) {
        add("CUT_DEPTH_MISSING", "Profundidade de corte total não informada pelo operador.");
      }
      const preview = analyzeFullPlanDxfDepth(nesting.sheets, faceAPieces, settings);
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
