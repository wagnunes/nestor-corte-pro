/**
 * Lista de materiais pronta para impressão / Salvar como PDF (A4 retrato).
 * Usa diretamente os resumos da aba Orçamento > Materiais — sem recalcular
 * consumo, quantidades, fitas ou preço e sem consultar dados externos.
 */
import type { SheetSummary, TapeSummary } from "./materials-summary";

export interface MaterialsPrintInfo {
  projectName: string;
  client?: string;
  projectRef?: string;
  issuedAt?: Date;
}

const esc = (value: string | number | null | undefined): string =>
  String(value ?? "—").replace(/[&<>"']/g, (char) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char);

const n2 = (value: number) =>
  value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function materialsListHtml(
  sheets: SheetSummary,
  tapes: TapeSummary,
  info: MaterialsPrintInfo,
): string {
  const estimated = sheets.estimated;
  const date = (info.issuedAt ?? new Date()).toLocaleString("pt-BR");
  const project = info.projectName.trim() || "NÃO INFORMADO";
  const sheetHead = estimated
    ? "<tr><th>Material</th><th>Esp. (mm)</th><th>Área das peças (m²)</th></tr>"
    : "<tr><th>Material</th><th>Esp. (mm)</th><th>Chapas</th><th>Área/chapa (m²)</th><th>Área total (m²)</th></tr>";
  const sheetRows = sheets.groups.map((g) => [
    "<tr>",
    '<td class="name">' + esc(g.material) + "</td>",
    '<td class="num">' + esc(g.thickness) + "</td>",
    estimated ? "" : '<td class="num">' + g.sheetCount + "</td>",
    estimated ? "" : '<td class="num">' + (g.areaPerSheetM2 === null ? "—" : n2(g.areaPerSheetM2)) + "</td>",
    '<td class="num">' + n2(g.totalAreaM2) + "</td>",
    "</tr>",
  ].join("")).join("\n");
  const sheetTotal = estimated
    ? '<tr><td class="name">Total estimado</td><td></td><td class="num">' + n2(sheets.totalAreaM2) + "</td></tr>"
    : '<tr><td class="name">Total</td><td></td><td class="num">' + sheets.totalSheets +
      '</td><td></td><td class="num">' + n2(sheets.totalAreaM2) + "</td></tr>";
  const tapeRows = tapes.groups.map((g) => [
    "<tr>",
    '<td class="name">' + esc(g.tape) + "</td>",
    '<td class="name">' + esc(g.material) + "</td>",
    '<td class="num">' + esc(g.thickness) + "</td>",
    '<td class="num">' + n2(g.meters) + "</td>",
    "</tr>",
  ].join("")).join("\n");
  const meta = [
    '<strong>' + esc(project) + '</strong>',
    info.client?.trim() ? "Cliente: " + esc(info.client) : "",
    info.projectRef?.trim() ? "Ref.: " + esc(info.projectRef) : "",
  ].filter(Boolean).join(" · ");
  const styles = [
    "@page { size: A4 portrait; margin: 13mm 11mm; }",
    "* { box-sizing: border-box; }",
    'body { font-family: "Segoe UI", Arial, sans-serif; font-size: 10px; color: #1f2937; margin: 0; background: #fff; }',
    "h1 { font-size: 18px; color: #14213d; margin: 0 0 6px; }",
    "h2 { font-size: 12px; color: #14213d; margin: 0; padding: 9px 10px; background: #f3f5f7; border-bottom: 1px solid #d9e0e7; }",
    ".meta { color: #4b5563; font-size: 10px; margin-bottom: 14px; line-height: 1.6; overflow-wrap: anywhere; }",
    ".section { border: 1px solid #d9e0e7; border-radius: 5px; margin: 0 0 14px; overflow: hidden; }",
    "table { width: 100%; border-collapse: collapse; table-layout: auto; }",
    "thead { display: table-header-group; }",
    "tfoot { display: table-row-group; }",
    "tr { break-inside: avoid; page-break-inside: avoid; }",
    "th, td { border-bottom: 1px solid #e7ebef; padding: 6px 7px; vertical-align: top; overflow-wrap: anywhere; }",
    "th { background: #f9fafb; font-weight: 700; color: #334155; text-align: left; font-size: 9px; }",
    "td.name { text-align: left; }",
    "td.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }",
    "tfoot td { font-weight: 700; background: #f3f5f7; color: #14213d; border-bottom: 0; }",
    ".warning { margin: 0 10px 10px; padding: 8px 9px; color: #92400e; background: #fffbeb; border: 1px solid #fcd34d; font-weight: 600; }",
    ".empty { padding: 10px; color: #64748b; }",
    ".note { font-size: 9px; color: #64748b; margin: 12px 0 0; line-height: 1.5; }",
    "@media print { body { print-color-adjust: exact; -webkit-print-color-adjust: exact; } }",
  ].join("\n");
  return [
    '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">',
    "<title>Lista de materiais — " + esc(project) + "</title>",
    "<style>" + styles + "</style></head><body>",
    "<h1>Lista de materiais</h1>",
    '<div class="meta">' + meta + "<br>Emitido em " + esc(date) + "</div>",
    '<section class="section"><h2>Chapas por material e espessura</h2>',
    estimated
      ? '<p class="warning">Nesting não gerado: áreas estimadas pelas peças. A quantidade de chapas não foi calculada.</p>'
      : "",
    sheets.groups.length
      ? "<table><thead>" + sheetHead + "</thead><tbody>" + sheetRows +
        "</tbody><tfoot>" + sheetTotal + "</tfoot></table>"
      : '<p class="empty">Nenhuma chapa ou peça com dimensão válida.</p>',
    "</section>",
    '<section class="section"><h2>Fitas de borda por material e espessura</h2>',
    tapes.groups.length
      ? '<table><thead><tr><th>Fita</th><th>Material da peça</th><th>Esp. (mm)</th><th>Metragem (ml)</th></tr></thead><tbody>' +
        tapeRows + '</tbody><tfoot><tr><td colspan="3">Total</td><td class="num">' +
        n2(tapes.totalMeters) + "</td></tr></tfoot></table>"
      : '<p class="empty">Nenhuma fita de borda marcada nas peças.</p>',
    "</section>",
    '<p class="note">Relatório de consumo, sem valores de venda. Chapas conforme o nesting existente; ' +
      'fitas conforme as arestas marcadas nas peças, multiplicadas pela quantidade.</p>',
    "<script>window.onload = function () { window.focus(); window.print(); };<\/script>",
    "</body></html>",
  ].join("\n");
}
