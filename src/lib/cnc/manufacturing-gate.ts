/**
 * Regra única para liberar arquivos de fabricação.
 * Chamadas de interface e exportadores devem consultar a mesma função.
 * Nenhum erro CRITICAL/ERROR, peça perdida ou nesting desatualizado pode liberar CNC/DXF.
 */
import { analyzeFullPlanDxfDepth, isLargeHoleCut, throughCutDepth } from "./dxf";
import { validateProject } from "./validation";
import { gapForSheet } from "./import-sheet";
import { shapesClear, shapeWithinSheet } from "./nesting-shapes";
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
  ocrBlocked?: boolean;
  requireDxfDepths?: boolean;
  /** Uma chapa contém apenas parte das cópias de uma peça; não exige quantidade do projeto completo. */
  verifyQuantities?: boolean;
}

export interface ManufacturingGate {
  canExport: boolean;
  blockers: ManufacturingBlocker[];
}

/** Revalida o plano físico atual sem refazer o encaixe nem ignorar erros de fabricação. */
export function validateExistingNesting(input: ManufacturingGateInput): ManufacturingGate {
  const result = evaluateManufacturingGate({ ...input, nestingStale: false });
  const byId = new Map(input.pieces.map((piece) => [piece.id, piece]));
  const add = (code: string, message: string) => result.blockers.push({ code, message });
  for (const sheet of input.nesting?.sheets ?? []) {
    const gap = gapForSheet(input.settings.sheet, sheet.thickness);
    if (!sheet.offcutId && (sheet.width !== input.settings.sheet.width || sheet.height !== input.settings.sheet.height)) {
      add("SHEET_DIMENSIONS_CHANGED", "As dimensões da chapa mudaram: reprocesse o nesting.");
    }
    for (const item of sheet.items) {
      const piece = byId.get(item.pieceId);
      if (!piece) continue;
      const quarterTurn = item.rotation === 90 || item.rotation === 270;
      const width = quarterTurn ? piece.height : piece.width;
      const height = quarterTurn ? piece.width : piece.height;
      if (item.width !== width || item.height !== height) add("PIECE_DIMENSIONS_CHANGED", `Peça ${piece.code}: dimensões diferentes do plano; reprocesse.`);
      if (![0, 90, 180, 270].includes(item.rotation) ||
        (item.rotation !== 0 && (piece.rotationLocked || !input.settings.allowRotation)) ||
        (quarterTurn && (piece.grainDirection === "vertical" || piece.grainDirection === "horizontal"))) {
        add("ROTATION_INVALID", `Peça ${piece.code}: rotação incompatível com as regras atuais.`);
      }
      if (!shapeWithinSheet(item, piece, sheet.width, sheet.height, input.settings.sheet.margin)) {
        add("CURRENT_MARGIN_CONFLICT", `Peça ${piece.code}: margem configurada não respeitada.`);
      }
      if (sheet.material !== piece.material || sheet.thickness !== (piece.thickness ?? input.settings.sheet.thickness)) {
        add("SHEET_MATERIAL_CHANGED", `Peça ${piece.code}: material ou espessura diferente da chapa.`);
      }
    }
    for (let i = 0; i < sheet.items.length; i++) {
      for (let j = i + 1; j < sheet.items.length; j++) {
        const a = sheet.items[i], b = sheet.items[j];
        if (!a || !b) continue;
        const pa = byId.get(a.pieceId), pb = byId.get(b.pieceId);
        if (pa && pb && !shapesClear(a, pa, b, pb, input.settings, gap)) {
          add("CURRENT_GAP_CONFLICT", `GAP configurado não respeitado entre ${a.code} e ${b.code}.`);
        }
      }
    }
  }
  return { canExport: result.blockers.length === 0, blockers: result.blockers };
}

export function evaluateManufacturingGate(input: ManufacturingGateInput): ManufacturingGate {
  const { pieces, settings, nesting } = input;
  const blockers: ManufacturingBlocker[] = [];
  const add = (code: string, message: string) => { blockers.push({ code, message }); };

  if (!nesting || nesting.sheets.length === 0) add("NESTING_MISSING", "Execute o nesting antes da exportação de fabricação.");
  if (input.nestingStale) add("NESTING_STALE", "O nesting está desatualizado: reprocesse antes de exportar.");
  if (input.ocrBlocked) add("OCR_BLOCKED", "A conferência de dimensões após OCR identificou inconsistências críticas.");
  if (input.audit?.critical) add("AUDIT_LOSS", "A auditoria identificou perda de peças ou operações entre importação e processamento.");

  const validation = validateProject(pieces, settings, input.tools ?? [], nesting);
  for (const issue of validation.issues) {
    if (issue.severity === "CRITICAL" || issue.severity === "ERROR") add(issue.code, issue.message);
  }

  // A rotina de recorte para furos > Ø35 converte a usinagem em corte passante.
  // Até haver uma regra explícita para rebaixos grandes, não permitir perda silenciosa de profundidade.
  for (const piece of pieces) {
    const full = throughCutDepth(piece, settings);
    for (const op of piece.operations) {
      if (isLargeHoleCut(op) && op.depth !== null && full !== null && op.depth < full - 0.01) {
        add("PARTIAL_HOLE_AS_THROUGH_CUT", "Peça " + piece.code + ": furo Ø" + op.diameter +
          " mm com profundidade " + op.depth + " mm seria convertido em recorte passante.");
      }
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
