import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, FileArchive, FileDown, Layers3, Printer } from "lucide-react";
import { PageHeader } from "@/components/cnc/AppShell";
import { useCnc } from "@/lib/cnc/store";
import { analyzeFullPlanDxfDepth, generateFullPlanDxf } from "@/lib/cnc/dxf";
import { validateNestingClearances } from "@/lib/cnc/nesting-validation";
import { evaluateManufacturingGate } from "@/lib/cnc/manufacturing-gate";
import { isRhexVBitBevel } from "@/lib/cnc/rhex-vbit-bevel";
import { exportSheetTap } from "@/lib/cnc/cnc/cnc-exporter";
import { buildLabels } from "@/lib/cnc/labels";
import { buildCutPlanPdf, buildLabelsPdf, readPackageLabelOptions } from "@/lib/cnc/production-documents";
import {
  buildProjectZip,
  downloadBlob,
  operationsCsv,
  piecesCsv,
  reportHtml,
  validationCsv,
} from "@/lib/cnc/exporters";

export const Route = createFileRoute("/_authenticated/relatorios")({
  head: () => ({
    meta: [
      { title: "Relatórios e exportação — CNC NEST PRO" },
      {
        name: "description",
        content:
          "Exportação de DXF, TAP, etiquetas e plano de corte em PDF, listas CSV e pacote ZIP completo do projeto.",
      },
      { property: "og:title", content: "Relatórios e exportação — CNC NEST PRO" },
      { property: "og:description", content: "Gere DXF, TAP, PDFs, CSV e o ZIP completo do plano de corte." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: RelatoriosPage,
});

function RelatoriosPage() {
  const { project, setProject, pieces, nesting, nestingStale, validation, audit, ocrReport, exportUnlocked, exportUnlockReason, unlockExport } =
    useCnc();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [readyPackage, setReadyPackage] = useState<{
    blob: Blob;
    filename: string;
    sourceProject: object;
    sourcePieces: object;
    sourceNesting: object;
  } | null>(null);
  const packageReady = readyPackage &&
    readyPackage.sourceProject === project &&
    readyPackage.sourcePieces === pieces &&
    readyPackage.sourceNesting === nesting
    ? readyPackage
    : null;
  const ocrBlocked = ocrReport?.blocking ?? false;
  const manufacturingGate = evaluateManufacturingGate({ pieces, settings: project.settings, nesting, nestingStale, audit, ocrBlocked, requireDxfDepths: true });
  const clearanceValidation = validateNestingClearances(nesting, project.settings.sheet, pieces, project.settings);
  const depthPreview = nesting ? analyzeFullPlanDxfDepth(nesting.sheets, pieces, project.settings) : null;
  const cutMode = project.settings.cutDepthMode ?? "PIECE_THICKNESS";
  const operatorDepth = project.settings.operatorCutDepth ?? null;
  const operatorDepthMissing = cutMode === "OPERATOR" && !(operatorDepth !== null && operatorDepth > 0);
  const updateCut = (patch: Partial<typeof project.settings>) =>
    setProject({ ...project, settings: { ...project.settings, ...patch } });
  const missingDepthCount = (depthPreview?.missingDepthOperations.length ?? 0) + (operatorDepthMissing ? 1 : 0);
  const critical = validation.counts.CRITICAL > 0 || audit.critical || ocrBlocked || clearanceValidation.issues.length > 0;
  const blocked = critical && !exportUnlocked;
  const dxfBlocked = (critical || missingDepthCount > 0) && !exportUnlocked;

  const guard = (fn: () => void | Promise<void>, requiresDxf = false) => {
    if (!manufacturingGate.canExport) { toast.error("Exportação de fabricação bloqueada: " + manufacturingGate.blockers[0]?.message); return; }
    if (blocked || (requiresDxf && dxfBlocked)) {
      if (requiresDxf && missingDepthCount > 0)
        toast.error(`DXF BLOQUEADO — ${missingDepthCount} operação(ões) de usinagem sem profundidade definida.`);
      else
      toast.error("EXPORTAÇÃO BLOQUEADA — existem erros críticos que podem comprometer a fabricação.");
      return;
    }
    if (!nesting) {
      toast.error("Execute o nesting antes de exportar.");
      return;
    }
    void fn();
  };

  const openReport = () => {
    const html = reportHtml(project, pieces, nesting, validation.issues, audit);
    const w = window.open("", "_blank");
    if (!w) {
      downloadBlob(html, "RELATORIO.html", "text/html;charset=utf-8");
      return;
    }
    w.document.write(html);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 400);
  };

  return (
    <div className="reports-page">
      <PageHeader
        title="Relatórios e exportação"
        description="DXF em escala 1:1, unidade mm, geometria nominal por layer — sem toolpath, pronto para importação no Vectric Aspire."
      />

      {(blocked || dxfBlocked) && (
        <section className="panel mb-4 border-critical/40 bg-critical/5 p-4">
          <h2 className="text-sm font-semibold text-critical">EXPORTAÇÃO BLOQUEADA</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Motivo: existem erros críticos que podem comprometer a fabricação (
             {validation.counts.CRITICAL} de validação{audit.critical ? " + perda na auditoria" : ""}
            {ocrBlocked ? ` + ${ocrReport!.counts.CRITICAL} de consistência dimensional pós-OCR` : ""}).
          </p>
          {ocrBlocked && (
            <ul className="mt-2 space-y-1 text-xs text-critical">
              {ocrReport!.issues
                .filter((i) => i.severity === "CRITICAL")
                .slice(0, 10)
                .map((i, idx) => (
                  <li key={idx}>
                    <span className="num mr-1">{i.code}</span>
                    {i.message}
                  </li>
                ))}
            </ul>
          )}
          {clearanceValidation.issues.length > 0 && (
            <ul className="mt-2 space-y-1 text-xs text-critical">
              {clearanceValidation.issues.slice(0, 10).map((issue) => (
                <li key={issue.id}>{issue.message}</li>
              ))}
            </ul>
          )}
          {missingDepthCount > 0 && (
            <p className="mt-2 text-xs text-critical">
              {missingDepthCount} operação(ões) de usinagem sem profundidade definida. O DXF usaria Z = 0; revise antes de liberar.
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Justificativa para liberar a exportação (registrada)"
              className="min-w-64 flex-1 rounded border border-input bg-card px-2 py-1.5 text-sm"
            />
            <button
              onClick={() => {
                if (reason.trim().length < 8) {
                  toast.error("Informe uma justificativa com ao menos 8 caracteres.");
                  return;
                }
                unlockExport(reason.trim());
                toast.success("Liberação registrada sob responsabilidade do usuário.");
              }}
              className="rounded border border-critical/50 bg-critical/10 px-3 py-1.5 text-sm text-critical hover:bg-critical/20"
            >
              Liberar sob responsabilidade
            </button>
          </div>
        </section>
      )}

      {exportUnlocked && exportUnlockReason && (
        <p className="mb-4 rounded border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
          Exportação liberada manualmente. Justificativa registrada: “{exportUnlockReason}”
        </p>
      )}

      <section className="panel reports-depth-preview mb-4 overflow-hidden" aria-labelledby="dxf-depth-preview-title">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div>
            <h2 id="dxf-depth-preview-title" className="flex items-center gap-2 text-sm font-semibold">
              <Layers3 className="size-4 text-primary" /> Prévia de coordenadas Z do DXF
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Valores efetivos que serão gravados nas entidades, agrupados por camada.
            </p>
          </div>
          {depthPreview && (
            <span className="num reports-entity-count text-xs text-muted-foreground">{depthPreview.totalEntities} entidades</span>
          )}
        </div>

        <div className="border-b border-border bg-muted/30 px-4 py-3 text-sm">
          <div className="flex flex-wrap items-center gap-4">
            <span className="font-semibold">Corte total (01_CORTE):</span>
            <label className="flex items-center gap-2">
              <input type="radio" name="cut-mode" checked={cutMode === "PIECE_THICKNESS"}
                onChange={() => updateCut({ cutDepthMode: "PIECE_THICKNESS" })} />
              Espessura real da peça
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="cut-mode" checked={cutMode === "OPERATOR"}
                onChange={() => updateCut({ cutDepthMode: "OPERATOR" })} />
              Profundidade definida pelo operador
            </label>
            {cutMode === "OPERATOR" && (
              <label className="flex items-center gap-2">
                <input type="number" min={0.1} step={0.1} aria-label="Profundidade de corte (mm)"
                  className="num w-24 rounded border border-border bg-background px-2 py-1"
                  value={operatorDepth ?? ""}
                  onChange={(e) => {
                    const v = e.target.value === "" ? null : Number(e.target.value);
                    updateCut({ operatorCutDepth: v !== null && Number.isFinite(v) ? v : null });
                  }} />
                mm
              </label>
            )}
          </div>
          <p className={"mt-2 text-xs " + (operatorDepthMissing ? "font-semibold text-destructive" : "text-muted-foreground")}>
            Regra ativa:{" "}
            {cutMode === "PIECE_THICKNESS"
              ? "Z = −espessura informada de cada peça (peças sem espessura ficam em Z = 0 e são destacadas)."
              : operatorDepthMissing
                ? "profundidade do operador NÃO INFORMADA — DXF bloqueado até definir o valor."
                : `Z = −${operatorDepth!.toFixed(3)} mm em todos os contornos de corte total.`}
          </p>
        </div>

        {!depthPreview ? (
          <p className="p-4 text-sm text-muted-foreground">Execute o nesting para calcular a prévia de Z.</p>
        ) : (
          <>
            {missingDepthCount > 0 && (
              <div className="border-b border-critical/40 bg-critical/5 p-4">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-critical">
                  <AlertTriangle className="size-4" /> Operações sem profundidade definida
                </h3>
                <div className="mt-2 overflow-x-auto">
                  <table className="reports-missing-depth-table w-full min-w-[620px] text-left text-xs">
                    <thead className="text-muted-foreground">
                      <tr>
                        <th className="pb-2 pr-4 font-medium">Peça</th>
                        <th className="pb-2 pr-4 font-medium">Operação</th>
                        <th className="pb-2 pr-4 font-medium">Tipo</th>
                        <th className="pb-2 pr-4 font-medium">Camada</th>
                        <th className="pb-2 text-right font-medium">Cópias</th>
                      </tr>
                    </thead>
                    <tbody>
                      {depthPreview.missingDepthOperations.map((item) => (
                        <tr key={`${item.pieceId}:${item.operationId}`} className="border-t border-critical/20 text-critical">
                          <td className="py-2 pr-4 font-medium">{item.pieceCode}</td>
                          <td className="num py-2 pr-4">{item.operationId}</td>
                          <td className="num py-2 pr-4">{item.operationType}</td>
                          <td className="num py-2 pr-4">{item.layer}</td>
                          <td className="num py-2 text-right">{item.affectedCopies}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="reports-depth-table w-full min-w-[620px] text-left text-xs">
                <thead className="bg-secondary/40 text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2 font-medium">Camada</th>
                    <th className="px-4 py-2 font-medium">Entidades</th>
                    <th className="px-4 py-2 font-medium">Tipos</th>
                    <th className="px-4 py-2 text-right font-medium">Z aplicado (mm)</th>
                  </tr>
                </thead>
                <tbody>
                  {depthPreview.layers.map((row) => {
                    const hasUndefinedDepth = depthPreview.missingDepthOperations.some((item) => item.layer === row.layer);
                    return (
                      <tr key={row.layer} className={hasUndefinedDepth ? "border-t border-critical/30 bg-critical/5" : "border-t border-border"}>
                        <td className="num px-4 py-2 font-medium">{row.layer}</td>
                        <td className="num px-4 py-2">{row.entityCount}</td>
                        <td className="num px-4 py-2 text-muted-foreground">
                          {Object.entries(row.entityTypes).map(([type, count]) => `${type} ${count}`).join(" · ")}
                        </td>
                        <td className={`num px-4 py-2 text-right font-semibold ${hasUndefinedDepth ? "text-critical" : "text-foreground"}`}>
                          {row.zValues.map((z) => `${z.toFixed(3)}`).join(" / ")}
                          {hasUndefinedDepth ? " · SEM PROFUNDIDADE" : ""}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <div className="reports-export-grid grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Card
          title="DXF — plano completo"
          desc="Todas as chapas em um único arquivo, escala 1:1, layers padronizadas."
          icon={<FileDown className="size-4" />}
          onClick={() => {
            if (pieces.some((piece) => piece.operations.some(isRhexVBitBevel))) {
              toast.error("O plano tem chanfro V-bit. Exporte os arquivos pela aba CNC .TAP.");
              return;
            }
            guard(
              () =>
              downloadBlob(
                generateFullPlanDxf(nesting!.sheets, pieces, project.settings),
                "PLANO_CORTE_COMPLETO.dxf",
                "application/dxf",
              ),
              true,
            );
          }}
        />
        <Card
          title="Lista de peças (CSV)"
          desc="Código, dimensões, material, veio, fitas, chapa, posição e rotação."
          icon={<FileDown className="size-4" />}
          onClick={() => guard(() => downloadBlob(piecesCsv(pieces, nesting), "LISTA_PECAS.csv", "text/csv;charset=utf-8"))}
        />
        <Card
          title="Lista de operações (CSV)"
          desc="piece_id, type, x, y, dimensões, diâmetro, profundidade, face e ferramenta."
          icon={<FileDown className="size-4" />}
          onClick={() => guard(() => downloadBlob(operationsCsv(pieces), "LISTA_OPERACOES.csv", "text/csv;charset=utf-8"))}
        />
        <Card
          title="Validação (CSV)"
          desc="Todas as ocorrências classificadas por severidade."
          icon={<FileDown className="size-4" />}
          onClick={() => downloadBlob(validationCsv(validation.issues), "VALIDACAO.csv", "text/csv;charset=utf-8")}
        />
        <Card
          title="Relatório PDF"
          desc="Capa, resumo, mapas por chapa, operações e auditoria (imprimir como PDF)."
          icon={<Printer className="size-4" />}
          onClick={() => guard(openReport)}
        />
        <Card
          title="Pacote ZIP completo"
          desc={packageReady
            ? "Pacote pronto. Clique para baixar o ZIP."
            : "Somente CHAPAS_TAP/, ETIQUETAS_PDF/ e PLANO_DE_CORTE_PDF/. O plano não exibe fitas de borda."}
          icon={<FileArchive className="size-4" />}
          busy={busy}
          onClick={() => {
            if (packageReady) {
              downloadBlob(packageReady.blob, packageReady.filename, "application/zip");
              toast.success("Download do pacote ZIP iniciado.");
              return;
            }
            guard(async () => {
              setReadyPackage(null);
              setBusy(true);
              try {
                const results = nesting!.sheets.map((sheet) => exportSheetTap(sheet, pieces, project.settings));
                const failedTap = results.find((result) => result.text === null);
                if (failedTap) {
                  const detail = failedTap.issues.find((issue) => issue.level === "ERROR")?.message;
                  throw new Error(`TAP bloqueado: ${failedTap.filename}.${detail ? ` ${detail}` : ""}`);
                }
                const labelsPdf = await buildLabelsPdf(
                  buildLabels(project, pieces, nesting),
                  readPackageLabelOptions(window.localStorage),
                );
                const cutPlanPdf = await buildCutPlanPdf(project, pieces, nesting!);
                const blob = await buildProjectZip({
                  tapFiles: results.map((result) => ({ filename: result.filename, text: result.text })),
                  labelsPdf,
                  cutPlanPdf,
                });
                setReadyPackage({
                  blob,
                  filename: `PLANO_CORTE_${project.projectRef || "PROJETO"}.zip`,
                  sourceProject: project,
                  sourcePieces: pieces,
                  sourceNesting: nesting!,
                });
                toast.success("Pacote ZIP pronto. Clique novamente no cartão para baixar.");
              } catch (error) {
                toast.error(error instanceof Error ? error.message : "Não foi possível gerar o pacote ZIP.");
              } finally {
                setBusy(false);
              }
            }, true);
          }}
        />
      </div>

      <section className="panel reports-compatibility mt-4 p-4">
        <h2 className="tech-label mb-2">Compatibilidade Vectric Aspire</h2>
        <p className="num text-xs text-muted-foreground">
          DXF → Vectric Aspire → Importação → Seleção das geometrias → Toolpath → Simulação → CNC
        </p>
        <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
          <li>• DXF R12 (AC1009) ASCII, escala 1:1, $INSUNITS = 4 (mm), origem no canto inferior esquerdo da chapa.</li>
          <li>• Contornos em POLYLINE/VERTEX/SEQEND fechadas (sem LWPOLYLINE), CIRCLE para furos, ARC nas extremidades de rasgo — sem SPLINE nem blocos.</li>
          <li>• Tabelas LTYPE/LAYER/STYLE declaradas e $EXTMIN/$EXTMAX conforme a geometria real, para zoom e escala corretos na importação.</li>
          <li>• Segmentos de tamanho zero, pontos duplicados e o ponto repetido no fechamento são descartados na geração.</li>
          <li>• Layers separadas por operação (00_CHAPA a 12_FACE_BOTTOM) para seleção rápida no Aspire.</li>
        </ul>

      </section>
    </div>
  );
}

function Card({
  title,
  desc,
  icon,
  onClick,
  busy,
}: {
  title: string;
  desc: string;
  icon: React.ReactNode;
  onClick: () => void;
  busy?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={busy}
      className="panel reports-export-card flex flex-col items-start gap-1 p-4 text-left transition-colors hover:border-primary/60 disabled:opacity-60"
    >
      <span className="flex items-center gap-2 text-sm font-medium">
        {icon} {title}
      </span>
      <span className="text-xs text-muted-foreground">{busy ? "Gerando..." : desc}</span>
    </button>
  );
}
