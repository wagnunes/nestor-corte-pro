/**
 * Saídas universais de seccionadora. CSV para integração via mapeamento,
 * JSON versionado e folha de operação imprimível.
 * NÃO são arquivos nativos de controlador e não geram GCode/TAP/F4G/DXF.
 */
import type { SawCut, SawPlan, SawSheet } from "./seccionadora";

export function assertCompleteSawPlan(plan: SawPlan): void {
  if (!plan.sheets.length || plan.unplaced.length ||
      plan.totalPieces !== plan.totalRequested)
    throw new Error("Plano incompleto: corrija todas as peças não posicionadas antes de exportar.");
}

function field(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+@-]/.test(raw) && typeof value !== "number" ? "'" + raw : raw;
  return '"' + safe.replaceAll('"', '""') + '"';
}
const csv = (rows: unknown[][]): string => "\uFEFF" + rows.map((row) => row.map(field).join(";")).join("\r\n") + "\r\n";
const fixed = (n: number): number => Number(n.toFixed(3));

export function sawPiecesCsv(plan: SawPlan): string {
  assertCompleteSawPlan(plan);
  const rows: unknown[][] = [[
    "Chapa","Material","Espessura_mm","Faixa","Ordem_na_faixa","Codigo","Id_peca",
    "Copia","X_mm","Y_mm","Comprimento_X_mm","Comprimento_Y_mm","Rotacao_graus","Largura_serra_mm",
  ]];
  for (const sheet of plan.sheets)
    for (const strip of sheet.strips)
      strip.items.forEach((p, i) => rows.push([
        sheet.index, sheet.material, sheet.thickness, strip.index, i + 1, p.code, p.pieceId,
        p.copyIndex, fixed(p.x), fixed(p.y), fixed(p.width), fixed(p.height), p.rotation,
        sheet.cuts[0]?.kerf ?? plan.settings.kerf,
      ]));
  return csv(rows);
}

export function sawCutsCsv(plan: SawPlan): string {
  assertCompleteSawPlan(plan);
  const rows: unknown[][] = [[
    "Chapa","Material","Espessura_mm","Etapa","Ordem","Faixa","Eixo_de_posicao",
    "Posicao_mm","Segmento_inicio_mm","Segmento_fim_mm","Largura_serra_mm",
    "Observacao",
  ]];
  for (const sheet of plan.sheets)
    for (const cut of sheet.cuts)
      rows.push([
        sheet.index, sheet.material, sheet.thickness, cut.stage, cut.order,
        cut.strip ?? "", cut.axis, fixed(cut.position),
        fixed(cut.from), fixed(cut.to), fixed(cut.kerf),
        cut.stage === 1 ? "Separar faixa, corte completo na área pré-refilada" :
          "Corte transversal apenas na faixa identificada",
      ]);
  return csv(rows);
}

export function sawOffcutsCsv(plan: SawPlan): string {
  assertCompleteSawPlan(plan);
  const rows: unknown[][] = [[
    "Chapa","Material","Espessura_mm","X_mm","Y_mm","Comprimento_X_mm","Comprimento_Y_mm","Area_m2",
  ]];
  for (const sheet of plan.sheets)
    for (const o of sheet.offcuts)
      rows.push([sheet.index, sheet.material, sheet.thickness, fixed(o.x), fixed(o.y),
        fixed(o.width), fixed(o.height), fixed(o.width * o.height / 1e6)]);
  return csv(rows);
}

export function sawPlanJson(plan: SawPlan): string {
  assertCompleteSawPlan(plan);
  return JSON.stringify({
    format: "NESTOR_SECCIONADORA_UNIVERSAL_V1",
    machineProgram: false,
    units: "mm",
    coordinateSystem: "chapa_origem_inferior_esquerda_X_direita_Y_cima",
    kerfConvention: "corte começa na borda superior/direita da medida nominal, avança para X/Y positivo",
    requiresPretrimIfMargin: (plan.settings.marginX ?? plan.settings.margin) > 0 || (plan.settings.marginY ?? plan.settings.margin) > 0,
    disclaimer: "Plano documental, NÃO é programa executável de seccionadora. Homologue layout, ferramenta e referencial com fabricante.",
    ...plan,
  }, null, 2);
}
const h = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;")
  .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const n = (v: number) => Number(v.toFixed(2)).toLocaleString("pt-BR");
function miniDiagram(sheet: SawSheet): string {
  const rects = sheet.items.map((item) =>
    '<rect x="' + item.x + '" y="' + (sheet.height - item.y - item.height) + '" width="' + item.width +
      '" height="' + item.height + '" fill="#d5e7de" stroke="#386b5e" stroke-width="2"/>' +
    '<text x="' + (item.x + item.width / 2) + '" y="' + (sheet.height - item.y - item.height / 2) +
      '" fill="#183c32" font-size="35" text-anchor="middle">' + h(item.code) + '</text>').join("");
  return '<svg viewBox="0 0 ' + sheet.width + ' ' + sheet.height +
    '" xmlns="http://www.w3.org/2000/svg" style="width:100%;max-height:230px;border:1px solid #777;background:#f8f6f2">' +
    '<rect x="0" y="0" width="' + sheet.width + '" height="' + sheet.height +
    '" fill="#efe7d7"/>' + rects + '</svg>';
}
function cutRow(c: SawCut): string {
  return "<tr><td>" + c.order + "</td><td>" + c.stage + "</td><td>" +
    (c.strip ?? "Geral") + "</td><td>" + c.axis + "</td><td>" + n(c.position) +
    "</td><td>" + n(c.from) + " → " + n(c.to) + "</td></tr>";
}
export function sawPrintHtml(plan: SawPlan, title: string): string {
  assertCompleteSawPlan(plan);
  const sections = plan.sheets.map((s) => {
    const pieces = s.strips.flatMap((strip) => strip.items.map((item, i) =>
      "<tr><td>" + strip.index + "." + (i + 1) + "</td><td>" + h(item.code) +
      "</td><td>" + n(item.width) + " × " + n(item.height) +
      "</td><td>" + item.rotation + "°</td></tr>")).join("");
    return '<section class="sheet"><h2>Chapa ' + s.index + " — " + h(s.material) + " · " +
      n(s.thickness) + " mm</h2><p>Chapa: " + n(s.width) + " × " + n(s.height) +
      " mm | Direção das faixas: " + s.direction + " | Aproveitamento: " + n(s.utilization) +
      "% | Cortes: " + s.cuts.length + "</p>" + miniDiagram(s) +
      '<h3>Peças, na ordem das faixas</h3><table><thead><tr><th>Faixa/ordem</th><th>Código</th><th>Dimensões (mm)</th><th>Rotação</th></tr></thead><tbody>' +
      pieces + "</tbody></table>" +
      '<h3>Sequência de cortes (1º faixas, 2º transversais)</h3><table><thead><tr><th>Ordem</th><th>Etapa</th><th>Faixa</th><th>Eixo</th><th>Posição (mm)</th><th>De → até (mm)</th></tr></thead><tbody>' +
      s.cuts.map(cutRow).join("") + "</tbody></table>" +
      "<p>Sobras recuperáveis: " + s.offcuts.map((o) => n(o.width) + " × " + n(o.height) + " mm").join("; ") + "</p></section>";
  }).join("");
  return '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>' +
    h(title) + ' — Seccionadora</title><style>body{font:12px Arial,sans-serif;color:#222;margin:20px;line-height:1.35}' +
    'h1{font-size:21px}h2{font-size:16px}h3{font-size:13px}table{border-collapse:collapse;width:100%;margin:8px 0 16px}' +
    'td,th{border:1px solid #aaa;padding:5px;text-align:left}th{background:#eee}' +
    '.sheet{page-break-after:always;margin:24px 0}.sheet:last-child{page-break-after:auto}' +
    '.warning{border:1px solid #b77;padding:8px;background:#fff4ee;margin:8px 0}' +
    '@media print{@page{size:A4 landscape;margin:10mm}body{margin:0}}</style></head><body>' +
    '<h1>' + h(title) + ' — Plano de seccionadora (2 etapas)</h1>' +
    '<p><strong>DOCUMENTO OPERACIONAL. NÃO É ARQUIVO DE COMANDO DA MÁQUINA.</strong></p>' +
    '<p>Serra: ' + n(plan.settings.kerf) + " mm | Pré-refilo X: " + n(plan.settings.marginX ?? plan.settings.margin) +
    " mm/lado | Pré-refilo Y: " + n(plan.settings.marginY ?? plan.settings.margin) +
    " mm/lado | " + plan.totalPieces + " peças | " + plan.sheets.length + " chapas</p>" +
    plan.warnings.map((w) => '<p class="warning">' + h(w) + "</p>").join("") +
    sections + "</body></html>";
}
