import { EPS } from "./geometry";
import { sheetName } from "./sheet-naming";
import type { Issue, NestingResult, PlacedPiece, Severity, SheetSpec, ValidationStatus } from "./types";
import type { Piece, ProjectSettings } from "./types";
import { sheetCommonLines } from "./common-line";
import { shapesClear, shapeWithinSheet } from "./nesting-shapes";
import { gapForSheet } from "./import-sheet";

export const REQUIRED_GAP_MM = 7;

export interface NestingValidationResult {
  issues: Issue[];
  status: ValidationStatus;
  counts: Record<Severity, number>;
  conflictingInstanceIds: Set<string>;
}

function axisGap(aStart: number, aSize: number, bStart: number, bSize: number): number {
  return Math.max(bStart - (aStart + aSize), aStart - (bStart + bSize), 0);
}

function piecesViolateGap(a: PlacedPiece, b: PlacedPiece, gap: number): boolean {
  const gapX = axisGap(a.x, a.width, b.x, b.width);
  const gapY = axisGap(a.y, a.height, b.y, b.height);
  return gapX < gap - EPS && gapY < gap - EPS;
}

export function validateNestingClearances(
  nesting: NestingResult | null,
  sheetSpec: SheetSpec,
  pieces?: Piece[],
  settings?: ProjectSettings,
): NestingValidationResult {
  const byId = new Map(pieces?.map((p) => [p.id, p]) ?? []);
  const issues: Issue[] = [];
  const conflictingInstanceIds = new Set<string>();
  let sequence = 0;
  const add = (code: string, message: string, instanceIds: string[] = [], sheetIndex?: number) => {
    issues.push({ id: `nesting-clearance-${sequence++}`, severity: "CRITICAL", code, message, ...(sheetIndex === undefined ? {} : { sheetIndex }) });
    instanceIds.forEach((id) => conflictingInstanceIds.add(id));
  };

  if (sheetSpec.gap < REQUIRED_GAP_MM - EPS) {
    add("GAP_CONFIG", `GAP configurado em ${sheetSpec.gap} mm; o mínimo obrigatório é ${REQUIRED_GAP_MM} mm.`);
  }
  if (!Number.isFinite(sheetSpec.margin) || sheetSpec.margin < 0) {
    add(
      "MARGIN_CONFIG",
      "A margem da chapa deve ser um número maior ou igual a zero.",
    );
  }

  if (nesting) {
    for (const sheet of nesting.sheets) {
      // Verificação usa o GAP efetivo da mesma espessura aplicada ao otimizador.
      const effectiveGap = gapForSheet(sheetSpec, sheet.thickness);
      if (effectiveGap < REQUIRED_GAP_MM - EPS)
        add("GAP_CONFIG", `${sheetName(sheet)}: GAP efetivo ${effectiveGap} mm abaixo do mínimo de ${REQUIRED_GAP_MM} mm.`, [], sheet.index);
      for (const item of sheet.items) {
        const left = item.x;
        const bottom = item.y;
        const right = sheet.width - (item.x + item.width);
        const top = sheet.height - (item.y + item.height);
        const minimum = Math.min(left, bottom, right, top);
        const piece = byId.get(item.pieceId);
        if (piece && !shapeWithinSheet(item, piece, sheet.width, sheet.height, sheetSpec.margin)) {
          add("SHEET_MARGIN_CONFLICT", `${sheetName(sheet)}: peça ${item.code} (${item.copyIndex}) ultrapassa a margem configurada de ${sheetSpec.margin} mm.`, [item.instanceId], sheet.index);
          continue;
        }
        if (piece) continue;
        if (minimum < sheetSpec.margin - EPS) {
          add(
            "SHEET_MARGIN_CONFLICT",
            `${sheetName(sheet)}: peça ${item.code} (${item.copyIndex}) está a ${Math.max(0, minimum).toFixed(2)} mm da borda; margem configurada ${sheetSpec.margin} mm.`,
            [item.instanceId],
            sheet.index,
          );
        }
      }

      const common = new Set(sheetCommonLines(sheet, byId, settings?.cnc).map((c) => `${c.a}|${c.b}`));
      for (let i = 0; i < sheet.items.length; i++) {
        for (let j = i + 1; j < sheet.items.length; j++) {
          const a = sheet.items[i];
          const b = sheet.items[j];
          if (!a || !b) continue;
          if (common.has(`${a.instanceId}|${b.instanceId}`) || common.has(`${b.instanceId}|${a.instanceId}`)) continue;
          const pa = byId.get(a.pieceId), pb = byId.get(b.pieceId);
          if (pa && pb && settings
            ? shapesClear(a, pa, b, pb, settings, effectiveGap - EPS)
            : !piecesViolateGap(a, b, effectiveGap)) continue;
          const gapX = axisGap(a.x, a.width, b.x, b.width);
          const gapY = axisGap(a.y, a.height, b.y, b.height);
          const measured = Math.max(gapX, gapY);
          add(
            "PIECE_GAP_CONFLICT",
            `${sheetName(sheet)}: GAP entre ${a.code} (${a.copyIndex}) e ${b.code} (${b.copyIndex}) é ${measured.toFixed(2)} mm; mínimo ${effectiveGap} mm.`,
            [a.instanceId, b.instanceId],
            sheet.index,
          );
        }
      }
    }
  }

  const counts: Record<Severity, number> = { CRITICAL: issues.length, ERROR: 0, WARNING: 0, INFO: 0 };
  return { issues, status: issues.length ? "CRITICAL" : "VALID", counts, conflictingInstanceIds };
}
