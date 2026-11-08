/** Estado visual de liberação por chapa no seletor da simulação TAP.
 * A mesma regra de bloqueio global governa os botões de download.
 * Nenhuma operação, arquivo TAP ou decisão CNC é alterada aqui.
 */
export type SheetExportStatus = "released" | "blocked-tap" | "blocked-project";

export function sheetExportStatus(
  tap: {text:string|null}, projectCanExport:boolean,
): SheetExportStatus {
  if(!tap.text)return "blocked-tap";
  if(!projectCanExport)return "blocked-project";
  return "released";
}

export const SHEET_EXPORT_STATUS_LABELS: Record<SheetExportStatus,string>={
  released:"Liberada para exportação",
  "blocked-tap":"Bloqueada: erro na geração ou validação do TAP",
  "blocked-project":"Bloqueada: pendência geral do projeto",
};
