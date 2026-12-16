/**
 * Exportadores: CSV de peças, CSV de operações, relatório HTML/PDF e ZIP completo.
 */
import JSZip from "jszip";
import { generateFullPlanDxf, generateSheetDxf } from "./dxf";
import { round } from "./geometry";
import type { AuditReport, Issue, NestingResult, Piece, Project } from "./types";
import { PRINT_TECHNICAL_PALETTE as PALETTE } from "./visual-palette";
import { sheetFileBase, sheetName } from "./sheet-naming";

export interface ProjectProductionFiles {
  tapFiles: readonly { filename: string; text: string | null }[];
  labelsPdf: Uint8Array;
  cutPlanPdf: Uint8Array;
}

function csvEscape(v: string | number | null): string {
  const s = v === null ? "" : String(v);
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function piecesCsv(pieces: Piece[], nesting: NestingResult | null): string {
  const header = [
    "codigo", "nome", "modulo_id", "modulo_descricao", "largura", "comprimento", "espessura", "quantidade", "material", "veio",
    "fita_top", "fita_bottom", "fita_left", "fita_right", "chapa", "pos_x", "pos_y", "rotacao",
  ];
  const rows: string[] = [header.join(";")];
  for (const p of pieces) {
    const placements = nesting
      ? nesting.sheets.flatMap((s) =>
          s.items.filter((i) => i.pieceId === p.id).map((i) => ({ sheet: s, item: i })),
        )
      : [];
    const base = [
      p.code, p.name, p.module?.number ?? "", p.module?.description ?? "",
      p.height ?? "", p.width ?? "", p.thickness ?? "", p.quantity, p.material, p.grainDirection,
      p.edgeBanding.top ? 1 : 0, p.edgeBanding.bottom ? 1 : 0, p.edgeBanding.left ? 1 : 0, p.edgeBanding.right ? 1 : 0,
    ];
    if (!placements.length) rows.push([...base, "", "", "", ""].map(csvEscape).join(";"));
    for (const pl of placements)
      rows.push(
        [...base, sheetName(pl.sheet), round(pl.item.x, 2), round(pl.item.y, 2), pl.item.rotation]
          .map(csvEscape)
          .join(";"),
      );
  }
  return rows.join("\n");
}

export function operationsCsv(pieces: Piece[]): string {
  const header = ["piece_id", "operation_id", "type", "x", "y", "width", "height", "diameter", "depth", "face", "tool"];
  const rows = [header.join(";")];
  for (const p of pieces)
    for (const o of p.operations)
      rows.push(
        [p.code, o.id, o.type, o.x, o.y, o.width, o.height, o.diameter, o.depth, o.face, o.tool]
          .map((v) => csvEscape(v as string | number | null))
          .join(";"),
      );
  return rows.join("\n");
}

export function validationCsv(issues: Issue[]): string {
  const rows = ["severidade;codigo;peca;operacao;mensagem"];
  for (const i of issues)
    rows.push([i.severity, i.code, i.pieceCode ?? "", i.operationId ?? "", i.message].map(csvEscape).join(";"));
  return rows.join("\n");
}

function sheetSvg(nesting: NestingResult, index: number): string {
  const s = nesting.sheets[index];
  if (!s) return "";
  const scale = 0.25;
  const parts = s.items.map(
    (i) =>
      `<rect x="${i.x * scale}" y="${(s.height - i.y - i.height) * scale}" width="${i.width * scale}" height="${
        i.height * scale
       }" fill="${PALETTE.cut}" fill-opacity="0.12" stroke="${PALETTE.cut}" stroke-width="0.6"/><text x="${
        (i.x + 6) * scale
       }" y="${(s.height - i.y - i.height + 24) * scale}" font-size="9" fill="${PALETTE.ink}">${i.code}</text>`,
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s.width * scale}" height="${s.height * scale}" viewBox="0 0 ${
    s.width * scale
   } ${s.height * scale}"><rect width="100%" height="100%" fill="${PALETTE.canvas}" stroke="${PALETTE.ink}"/>${parts.join("")}</svg>`;
}

export function reportHtml(
  project: Project,
  pieces: Piece[],
  nesting: NestingResult | null,
  issues: Issue[],
  audit: AuditReport,
): string {
  const totalPieces = pieces.reduce((a, p) => a + p.quantity, 0);
  const util = nesting ? round(nesting.averageUtilization, 2) : 0;
  const sheetsHtml = nesting
    ? nesting.sheets
        .map(
          (s, i) => `<section class="page"><h2>${sheetName(s)}</h2>
        <p>${s.width} × ${s.height} mm — ${s.items.length} peças — aproveitamento ${round(s.utilization, 2)}% — desperdício ${round(100 - s.utilization, 2)}%</p>
        ${sheetSvg(nesting, i)}
        <table><thead><tr><th>Peça</th><th>X</th><th>Y</th><th>Rot</th><th>Dim</th></tr></thead><tbody>
        ${s.items
          .map(
            (it) =>
              `<tr><td>${it.code}</td><td>${round(it.x, 2)}</td><td>${round(it.y, 2)}</td><td>${it.rotation}°</td><td>${round(
                it.width,
                2,
              )} × ${round(it.height, 2)}</td></tr>`,
          )
          .join("")}
        </tbody></table></section>`,
        )
        .join("")
    : "<p>Nesting não executado.</p>";

  const opsHtml = pieces
    .flatMap((p) =>
      p.operations.map(
        (o) =>
          `<tr><td>${p.code}</td><td>${o.type}</td><td>${o.x ?? "—"}</td><td>${o.y ?? "—"}</td><td>${
            o.diameter ?? "—"
          }</td><td>${o.width ?? "—"}</td><td>${o.height ?? "—"}</td><td>${o.depth ?? "—"}</td><td>${o.face}</td><td>${
            o.tool ?? "—"
          }</td></tr>`,
      ),
    )
    .join("");

  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<title>Relatório — ${project.name}</title>
<style>
body{font-family:ui-sans-serif,system-ui,sans-serif;color:#0f172a;margin:32px}
h1{font-size:28px} h2{font-size:18px;margin-top:28px;border-bottom:1px solid #cbd5e1;padding-bottom:4px}
table{border-collapse:collapse;width:100%;font-size:11px;margin-top:8px}
th,td{border:1px solid #cbd5e1;padding:4px 6px;text-align:left}
.cover{border:2px solid #0f172a;padding:24px;margin-bottom:24px}
.kpi{display:flex;gap:24px;flex-wrap:wrap} .kpi div{border:1px solid #cbd5e1;padding:12px;min-width:150px}
@media print{.page{page-break-inside:avoid}}
</style></head><body>
<div class="cover"><h1>PLANO DE CORTE CNC</h1>
<p><strong>Projeto:</strong> ${project.name}</p><p><strong>Cliente:</strong> ${project.client}</p>
<p><strong>Referência:</strong> ${project.projectRef}</p><p><strong>Responsável:</strong> ${project.responsible}</p>
<p><strong>Data:</strong> ${project.date}</p><p><strong>Versão:</strong> V${project.version}</p>
<p><strong>Chapa:</strong> ${project.settings.sheet.width} × ${project.settings.sheet.height} mm — margem ${project.settings.sheet.margin} mm — GAP ${project.settings.sheet.gap} mm — escala 1:1</p></div>
<h2>RESUMO</h2><div class="kpi">
<div><small>Total de peças</small><br><strong>${totalPieces}</strong></div>
<div><small>Total de chapas</small><br><strong>${nesting?.sheets.length ?? 0}</strong></div>
<div><small>Aproveitamento médio</small><br><strong>${util}%</strong></div>
<div><small>Desperdício</small><br><strong>${round(100 - util, 2)}%</strong></div>
<div><small>Operações CNC</small><br><strong>${pieces.reduce((a, p) => a + p.operations.length, 0)}</strong></div>
</div>
<h2>CHAPAS</h2>${sheetsHtml}
<h2>OPERAÇÕES CNC</h2><table><thead><tr><th>Peça</th><th>Tipo</th><th>X</th><th>Y</th><th>Ø</th><th>Larg</th><th>Comp</th><th>Prof</th><th>Face</th><th>Ferramenta</th></tr></thead><tbody>${opsHtml}</tbody></table>
<h2>AUDITORIA</h2>
<table><tbody>
<tr><th>Peças recebidas</th><td>${audit.piecesReceived}</td></tr>
<tr><th>Peças processadas</th><td>${audit.piecesProcessed}</td></tr>
<tr><th>Operações recebidas</th><td>${audit.operationsReceived}</td></tr>
<tr><th>Operações processadas</th><td>${audit.operationsProcessed}</td></tr>
<tr><th>Perdas</th><td>${audit.lossPieces} peças / ${audit.lossOperations} operações</td></tr>
</tbody></table>
<h2>ERROS E AVISOS</h2><table><thead><tr><th>Severidade</th><th>Código</th><th>Peça</th><th>Mensagem</th></tr></thead><tbody>
${issues.map((i) => `<tr><td>${i.severity}</td><td>${i.code}</td><td>${i.pieceCode ?? "—"}</td><td>${i.message}</td></tr>`).join("")}
</tbody></table>
</body></html>`;
}

export async function buildProjectZip(
  project: Project,
  pieces: Piece[],
  nesting: NestingResult | null,
  issues: Issue[],
  audit: AuditReport,
  production: ProjectProductionFiles,
): Promise<Blob> {
  const zip = new JSZip();
  const dxf = zip.folder("DXF")!;
  const maps = zip.folder("MAPAS")!;
  const rep = zip.folder("RELATORIO")!;
  const csv = zip.folder("CSV")!;
  const val = zip.folder("VALIDACAO")!;
  const taps = zip.folder("CHAPAS_TAP")!;
  const labels = zip.folder("ETIQUETAS_PDF")!;
  const cutPlan = zip.folder("PLANO_DE_CORTE_PDF")!;

  if (!production.tapFiles.length) throw new Error("Nenhum arquivo TAP disponível para o pacote.");
  const tapNames = new Set<string>();
  for (const tap of production.tapFiles) {
    if (tap.text === null) throw new Error(`Arquivo TAP bloqueado: ${tap.filename}. Revise as pendências na tela CNC.`);
    if (tapNames.has(tap.filename)) throw new Error(`Nome de arquivo TAP duplicado: ${tap.filename}.`);
    tapNames.add(tap.filename);
    taps.file(tap.filename, tap.text);
  }
  labels.file("ETIQUETAS.pdf", production.labelsPdf);
  cutPlan.file("PLANO_DE_CORTE.pdf", production.cutPlanPdf);

  if (nesting) {
    nesting.sheets.forEach((s) => {
      const name = sheetFileBase(s);
      dxf.file(`${name}.dxf`, generateSheetDxf(s, pieces, project.settings));
      maps.file(`${name}.svg`, sheetSvg(nesting, s.index - 1));
    });
    dxf.file("PLANO_CORTE_COMPLETO.dxf", generateFullPlanDxf(nesting.sheets, pieces, project.settings));
  }
  rep.file("RELATORIO.html", reportHtml(project, pieces, nesting, issues, audit));
  csv.file("LISTA_PECAS.csv", piecesCsv(pieces, nesting));
  csv.file("LISTA_OPERACOES.csv", operationsCsv(pieces));
  val.file("VALIDACAO.csv", validationCsv(issues));
  val.file("AUDITORIA.json", JSON.stringify(audit, null, 2));
  zip.file("PROJETO.json", JSON.stringify({ project, pieces }, null, 2));
  return zip.generateAsync({ type: "blob" });
}

export function downloadBlob(content: Blob | string, filename: string, mime = "text/plain;charset=utf-8") {
  const blob = typeof content === "string" ? new Blob([content], { type: mime }) : content;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
