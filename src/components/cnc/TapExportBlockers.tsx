import type { SheetTapResult } from "@/lib/cnc/cnc/cnc-exporter";
import type { ManufacturingBlocker } from "@/lib/cnc/manufacturing-gate";
import { sheetName } from "@/lib/cnc/sheet-naming";
import type { Piece } from "@/lib/cnc/types";

type TapSheet = Pick<SheetTapResult, "sheet" | "issues">;
type TapBlocker = Omit<ManufacturingBlocker, "code"> & { code?: string };

export function TapExportBlockers({ blockers, results, pieces, onSelectSheet, onEditPiece }: {
  blockers: readonly ManufacturingBlocker[];
  results: readonly TapSheet[];
  pieces: readonly Piece[];
  onSelectSheet: (index: number) => void;
  onEditPiece: (pieceId: string, operationId?: string) => void;
}) {
  const projectKeys = new Set(blockers.map((blocker) => blockerKey(blocker, blocker.sheetIndex)));
  const entries: TapBlocker[] = [...blockers];
  const byId = new Map(pieces.map((piece) => [piece.id, piece]));
  const sheetsById = new Map<number, number>();
  const sheetsByPiece = new Map<string, Set<number>>();

  results.forEach(({ sheet, issues }, index) => {
    sheetsById.set(sheet.index, index);
    for (const item of sheet.items) {
      const indices = sheetsByPiece.get(item.pieceId) ?? new Set<number>();
      indices.add(index);
      sheetsByPiece.set(item.pieceId, indices);
    }
    for (const issue of issues) {
      if (issue.level !== "ERROR") continue;
      const blocker = issue.manufacturingBlocker;
      if (blocker && (projectKeys.has(blockerKey(blocker, undefined)) || projectKeys.has(blockerKey(blocker, sheet.index)))) continue;
      entries.push({
        ...blocker,
        message: blocker?.message ?? issue.message,
        ...(issue.pieceId === undefined ? {} : { pieceId: issue.pieceId }),
        ...(issue.pieceId === undefined || issue.pieceCode === undefined ? {} : { pieceCode: issue.pieceCode }),
        ...(issue.operationId == null ? {} : { operationId: issue.operationId }),
        sheetIndex: sheet.index,
      });
    }
  });

  if (entries.length === 0) return null;

  return (
    <section aria-label="Pendências de exportação TAP" className="shrink-0 border-b border-critical/40 bg-critical/10 px-4 py-2 text-xs">
      <p role="alert" className="font-semibold text-critical">
        Exportação bloqueada · {entries.length} {entries.length === 1 ? "pendência" : "pendências"}
      </p>
      <ul className="mt-1 max-h-40 divide-y divide-critical/20 overflow-y-auto break-words text-foreground">
        {entries.map((entry, index) => {
          const piece = entry.pieceId === undefined ? undefined : byId.get(entry.pieceId);
          const operation = piece?.operations.find((op) => op.id === entry.operationId);
          const sheetPosition = entry.sheetIndex === undefined ? undefined : sheetsById.get(entry.sheetIndex);
          const sheetPositions = entry.code === "UNPLACED_PIECES" ? []
            : sheetPosition !== undefined ? [sheetPosition]
            : entry.pieceId === undefined ? [] : Array.from(sheetsByPiece.get(entry.pieceId) ?? []);
          const pieceCode = piece?.code ?? entry.pieceCode;
          const label = `Peça ${pieceCode}${piece?.name && piece.name !== pieceCode ? ` — ${piece.name}` : ""}`;
          const details = operation ? [
            operation.type,
            operation.x === null ? null : `X ${operation.x} mm`,
            operation.y === null ? null : `Y ${operation.y} mm`,
            operation.width === null || operation.height === null ? null : `${operation.width} × ${operation.height} mm`,
            operation.diameter === null ? null : `Ø ${operation.diameter} mm`,
            operation.depth === null ? null : `Profundidade ${operation.depth} mm`,
          ].filter(Boolean).join(" · ") : null;

          return (
            <li key={index} className="space-y-0.5 py-1.5">
              {(pieceCode || sheetPositions.length > 0) && (
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 font-semibold">
                  {pieceCode && (piece
                    ? <button type="button" className="text-left underline underline-offset-2" onClick={() => onEditPiece(piece.id, operation?.id)}>{label}</button>
                    : <span>{label}</span>)}
                  {sheetPositions.map((position) => (
                    <button key={position} type="button" className="text-left underline underline-offset-2" onClick={() => onSelectSheet(position)}>
                      Chapa {sheetName(results[position]!.sheet)}
                    </button>
                  ))}
                  {pieceCode && sheetPositions.length === 0 && <span>Sem chapa no nesting</span>}
                </div>
              )}
              <p>{entry.message}</p>
              {details && <p className="text-muted-foreground">Usinagem na peça · {details}</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function blockerKey(blocker: ManufacturingBlocker, sheetIndex: number | undefined): string {
  return JSON.stringify([blocker.code, blocker.message, blocker.pieceId, blocker.operationId, sheetIndex]);
}
