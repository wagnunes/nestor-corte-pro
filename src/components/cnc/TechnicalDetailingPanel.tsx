import { useEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { ChevronLeft, ChevronRight, Printer } from "lucide-react";
import { PageHeader } from "@/components/cnc/AppShell";
import { TechnicalSheet, TECHNICAL_PAGE_TITLES } from "@/components/cnc/TechnicalSheet";
import { TechnicalInstallationSheet } from "@/components/cnc/TechnicalInstallationSheet";
import { TechnicalElevationSheet, TechnicalPromobSheet } from "@/components/cnc/TechnicalPromobSheet";
import { TechnicalOriginalPrintSheet } from "./TechnicalOriginalPrintSheet";
import type { OriginalPrint } from "@/lib/cnc/promob-original-print";
import { TechnicalExecutiveSheet } from "./TechnicalExecutiveSheet";
import { executiveEnvironment, type ExecutiveDimension } from "@/lib/promob/model";
import { buildExecutiveBook, numberedExecutivePages, type ExecutiveDocumentPage } from "@/lib/promob/executive-book";
import { DimensionInspection } from "./DimensionInspection";
import { DEFAULT_DISABLED_EXECUTIVE_RULES, EXECUTIVE_RULES } from "@/lib/promob/cotagem";
import { executivePdf, deliverExecutivePdf } from "@/lib/promob/render";
import type { ExecutiveSource } from "@/lib/promob/entities";
import { Input } from "@/components/ui/input";
import { EMPTY_TECHNICAL_TITLE } from "@/components/cnc/TechnicalTitleBlock";
import sheetStyles from "@/components/cnc/technical-sheet.css?inline";
import { Button } from "@/components/ui/button";
import { scopeTechnicalPromobModule, type TechnicalPromobSource } from "@/lib/cnc/promob-print";
import { doorAndFrontIndices } from "@/lib/cnc/shared-scene";
import type { AssemblyRun } from "@/lib/cnc/technical-assembly";
import type { TechnicalPage } from "@/lib/cnc/technical-detailing";

type AssemblyPage =
  | { type: "executive"; page: ExecutiveDocumentPage }
  | { type: "original"; original: OriginalPrint }
  | { type: "drawing"; run: AssemblyRun }
  | { type: "elevation"; run: AssemblyRun; interior: boolean }
  | { type: "installation"; run: AssemblyRun; pointOffset: number }
  | { type: "schedule"; run: AssemblyRun; page: Extract<TechnicalPage, { kind: "panels" | "features" }> };

function getPages(runs: AssemblyRun[], bookPages: TechnicalPage[], options: {
  schedules: boolean; installation: boolean; moduleId?: string;
}): AssemblyPage[] {
  return runs.flatMap((run) => {
    const drawings: AssemblyPage[] = [{ type: "drawing", run }, { type: "elevation", run, interior: false }];
    if (doorAndFrontIndices(run.parts).length) drawings.push({ type: "elevation", run, interior: true });
    if (options.installation) {
      for (let offset = 0; offset < Math.max(1, run.installations?.length ?? 0); offset += 15) {
        drawings.push({ type: "installation", run, pointOffset: offset });
      }
    }
    if (!options.schedules) return drawings;
    const modules = new Set(run.modules);
    for (const page of bookPages) {
      if ((page.kind === "panels" || page.kind === "features") && modules.has(page.module) && (options.moduleId === undefined || options.moduleId === page.module.id)) drawings.push({ type: "schedule", run, page });
    }
    return drawings;
  });
}

export function TechnicalDetailingPanel({ source, moduleId, initialShowRoom }: {
  source: ExecutiveSource;
  moduleId: string | undefined;
  initialShowRoom: boolean;
}) {
  const scopedRun = useMemo(() => scopeTechnicalPromobModule(source, moduleId), [source, moduleId]);
  const [moduleOnly, setModuleOnly] = useState(!!scopedRun);
  const [runIndex, setRunIndex] = useState(-1);
  const [pageIndex, setPageIndex] = useState(0);
  const [showRoom, setShowRoom] = useState(initialShowRoom);
  const [includeSchedules, setIncludeSchedules] = useState(!!scopedRun);
  const [includeInstallation, setIncludeInstallation] = useState(false);
  const [includeOriginals, setIncludeOriginals] = useState(true);
  const [assemblyModuleIndex, setAssemblyModuleIndex] = useState(-1);
  const [error, setError] = useState("");

  const [executive, setExecutive] = useState(true);
  const [disabledRules, setDisabledRules] = useState<string[]>(DEFAULT_DISABLED_EXECUTIVE_RULES);
  const [inspected, setInspected] = useState<ExecutiveDimension>();
  const [preparing, setPreparing] = useState(false);
  const [prepared, setPrepared] = useState<{ blob: Blob; signature: string; all: boolean }>();
  const [fields, setFields] = useState(() => ({
    ...EMPTY_TECHNICAL_TITLE,
    ...source.clientFields,
    project: source.book.fileName.replace(/\.promob$/i, "").replace(/_backup_\d{4}-\d{2}-\d{2}_.*/i, ""),
    environment: executiveEnvironment(source.book.fileName),
    brand: "DIVINIZE",
    notes: source.clientFields?.notes.trim() || "Não Informado",
    responsible: source.clientFields?.responsible.trim() || "Não Informado",
  }));
  useEffect(() => { setShowRoom(initialShowRoom); }, [initialShowRoom]);
  useEffect(() => {
    setModuleOnly(!!scopedRun);
    setRunIndex(-1);
    setPageIndex(0);
  }, [scopedRun]);
  const runs = useMemo(() => moduleOnly && scopedRun ? [scopedRun] : source.runs, [moduleOnly, scopedRun, source.runs]);
  const selectedRun = runs[runIndex];
  const selectedModule = source.book.modules[assemblyModuleIndex];
  const pages = useMemo<AssemblyPage[]>(() => [
    ...(!executive && includeOriginals && !moduleOnly && !selectedRun ? source.originalPrints.map((original): AssemblyPage => ({ type: "original", original })) : []),
    ...(executive ? buildExecutiveBook(selectedRun ? [selectedRun] : runs, source.executiveEntities ?? [], disabledRules).map((page): AssemblyPage => ({ type: "executive", page })) : getPages(selectedRun ? [selectedRun] : runs, source.book.pages, {
    schedules: includeSchedules,
    installation: includeInstallation,
    ...(selectedModule && { moduleId: selectedModule.id }),
  }))], [includeOriginals, moduleOnly, selectedRun, source, executive, runs, disabledRules, includeSchedules, includeInstallation, selectedModule]);
  const activeIndex = Math.min(pageIndex, Math.max(0, pages.length - 1));
  const activePage = pages[activeIndex];
  const activeExecutive = activePage?.type === "executive" ? activePage.page : undefined;
  const activeLayout = activeExecutive?.type === "overview" ? activeExecutive.layout : undefined;
  const activeDimensions = activeLayout?.dimensions ?? (activeExecutive?.type === "detail" ? activeExecutive.dimensions :
    activeExecutive?.type === "thickness" ? activeExecutive.rows.map(({ dimension }) => dimension) : []);
  const rulesChanged = disabledRules.length !== DEFAULT_DISABLED_EXECUTIVE_RULES.length ||
    disabledRules.some((rule) => !DEFAULT_DISABLED_EXECUTIVE_RULES.includes(rule));
  const indexById = new Map(numberedExecutivePages(pages.flatMap((entry) => entry.type === "executive" ? [entry.page] : []))
    .map(({ page, number }) => [page.id, number]));
  const signature = JSON.stringify([fields, disabledRules, activeIndex, moduleOnly, moduleId, runIndex, executive, showRoom]);
  const hasOverflow = pages.some((entry) => entry.type === "executive" && entry.page.type === "overview" && !entry.page.layout.fitsPaper);

  function renderPage(page: AssemblyPage, index: number, interactive = false) {
    const info = {
      subject: page.type === "executive" ? page.page.run.name : page.type === "original" ? page.original.name : page.type === "schedule" ? `${page.page.module.code} · ${page.page.module.label}` : page.run.name,
      number: index + 1, total: pages.length,
    };
    if (page.type === "executive") return <TechnicalExecutiveSheet key={page.page.id} page={page.page}
      fields={fields} info={info} showRoom={showRoom} inspect={interactive ? setInspected : undefined}
      references={page.page.links.map(({ label, target }) => ({ label, number: indexById.get(target)! }))} />;
    if (page.type === "original") return <TechnicalOriginalPrintSheet key={index} original={page.original} fields={fields} info={info} />;
    if (page.type === "schedule") return <TechnicalSheet key={index} page={page.page} fields={fields} info={info} />;
    if (page.type === "elevation") return <TechnicalElevationSheet key={index} run={page.run}
      fields={fields} info={info} interior={page.interior} />;
    if (page.type === "installation") return <TechnicalInstallationSheet key={index} run={page.run} fields={fields}
      info={info} pointOffset={page.pointOffset} />;
    return <TechnicalPromobSheet key={index} run={page.run} fields={fields} showRoom={showRoom} info={info} />;
  }

  async function preparePdf(all: boolean) {
    if (!executive || !activePage || !activeExecutive || (all ? hasOverflow : activeLayout?.fitsPaper === false)) return;
    setError(""); setPreparing(true); setPrepared(undefined);
    const container = document.createElement("div");
    container.style.cssText = "position:fixed;left:-20000px;top:0;width:1123px";
    container.setAttribute("aria-hidden", "true");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      const chosen = all ? pages.map((page, index) => ({ page, index })) : [{ page: activePage, index: activeIndex }];
      flushSync(() => root.render(<>{chosen.map(({ page, index }) => renderPage(page, index))}</>));
      const sheets = Array.from(container.querySelectorAll<SVGSVGElement>("[data-executive-sheet] > svg"));
      if (sheets.length !== chosen.length) throw new Error("O total de páginas difere da prévia. Tente preparar o PDF novamente.");
      const blob = await executivePdf(sheets);
      setPrepared({ blob, signature, all });
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível gerar o PDF."); }
    finally { root.unmount(); container.remove(); setPreparing(false); }
  }

  function print() {
    if (!pages.length || hasOverflow) return;
    setError("");
    const popup = window.open("", "_blank");
    if (!popup) {
      setError("Permita pop-ups para imprimir as pranchas ou salvar em PDF.");
      return;
    }
    try {
      popup.opener = null;
      popup.document.documentElement.lang = "pt-BR";
      popup.document.title = `Detalhamento técnico — ${source.book.name}`;
      popup.document.body.className = "td-print-body";
      const styles = popup.document.createElement("style");
      styles.textContent = sheetStyles;
      popup.document.head.appendChild(styles);
      const root = createRoot(popup.document.body);
      flushSync(() => root.render(
        <>
          <div className="td-print-controls">
            <button type="button" onClick={() => popup.print()}>Imprimir / Salvar como PDF</button>
          </div>
          {pages.map((page, index) => renderPage(page, index))}
        </>,
      ));
      popup.addEventListener("pagehide", () => root.unmount(), { once: true });
      popup.focus();
      popup.print();
    } catch {
      popup.close();
      setError("Não foi possível preparar as pranchas para impressão.");
    }
  }

  return (
    <div className="min-w-0 space-y-4">
      <PageHeader title="Detalhamento técnico"
        description={source.book.fileName}
        actions={<>
          <Button variant="outline" disabled={!pages.length || hasOverflow} onClick={print}><Printer />Imprimir / PDF</Button>
          <Button variant="outline" disabled={preparing || !activeExecutive || activeLayout?.fitsPaper === false} onClick={() => void preparePdf(false)}>Preparar PDF da prancha</Button>
          <Button disabled={preparing || !executive || !pages.length || hasOverflow} onClick={() => void preparePdf(true)}>Preparar PDF completo</Button>
          {prepared?.signature === signature && <Button onClick={() => deliverExecutivePdf(prepared.blob, `DETALHAMENTO_${prepared.all ? "COMPLETO" : String(activeIndex + 1).padStart(2, "0")}.pdf`)}>
            {prepared.all ? "Baixar todas" : "Baixar PDF"}</Button>}
        </>}
      />
      {preparing && <p role="status">Preparando PDF vetorial…</p>}
      {hasOverflow && <p role="alert" className="rounded border border-warning p-3">Há pranchas cujas cotas excedem a área de desenho A4. Selecione um conjunto menor ou desative regras de cota no painel antes de exportar.</p>}
      <fieldset className="grid gap-3 rounded border border-border bg-card p-3 sm:grid-cols-2 lg:grid-cols-3">
        <legend className="px-1 font-semibold">Carimbo das pranchas</legend>
        {([ ["client", "Cliente"], ["environment", "Ambiente"], ["responsible", "Responsável"], ["notes", "Observação"],
          ["projectDate", "Data do projeto"], ["approvalDate", "Data de aprovação"] ] as const).map(([key, label]) => <label key={key} className="grid gap-1 text-sm">
          {label}<Input type={key.endsWith("Date") ? "date" : "text"} value={fields[key]} onChange={(event) => setFields({ ...fields, [key]: event.target.value })} />
        </label>)}
      </fieldset>
      {error && <p className="rounded border border-destructive/50 p-3 text-sm" role="alert">{error}</p>}
      {source.warning && <p className="rounded border border-warning/50 p-3 text-sm" role="status">{source.warning}</p>}
      <label className="flex items-center gap-2 rounded border border-border bg-card p-3 text-sm">
        <input type="checkbox" checked={executive} onChange={(event) => { setExecutive(event.target.checked); setPageIndex(0); }} />
        Pranchas executivas A4 (plantas, elevações, cortes e detalhes 3D)
      </label>
      {scopedRun && <label className="flex items-center gap-2 rounded border border-border bg-card p-3 text-sm">
        <input type="checkbox" checked={moduleOnly} onChange={(event) => {
          setModuleOnly(event.target.checked);
          setRunIndex(-1);
          setAssemblyModuleIndex(-1);
          setPageIndex(0);
        }} />
        Somente o módulo do visualizador · {scopedRun.name}
      </label>}
      <div className="flex flex-wrap items-end gap-3 rounded border border-border bg-card p-3">
        {!moduleOnly && <label className="grid min-w-0 basis-full gap-1 text-sm sm:flex-1">
          Conjuntos para visualizar e imprimir
          <select value={runIndex} onChange={(event) => { setRunIndex(Number(event.target.value)); setPageIndex(0); }}
            className="min-h-9 w-full min-w-0 rounded-md border border-input bg-background px-2">
            <option value={-1}>Projeto completo</option>
            {runs.map((run, index) => <option value={index} key={run.name}>{run.name} ({run.modules.length} módulos)</option>)}
          </select>
        </label>}
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" disabled={activeIndex === 0}
            aria-label="Prancha anterior" onClick={() => setPageIndex(activeIndex - 1)}><ChevronLeft /></Button>
          <span className="min-w-16 px-1 text-center text-sm tabular-nums" aria-live="polite">{pages.length ? activeIndex + 1 : 0} / {pages.length}</span>
          <Button variant="outline" size="icon" disabled={activeIndex >= pages.length - 1}
            aria-label="Próxima prancha" onClick={() => setPageIndex(activeIndex + 1)}><ChevronRight /></Button>
        </div>
        <label className="grid min-w-0 flex-1 gap-1 text-sm">
          Ir para prancha
          <select value={activeIndex} onChange={(event) => setPageIndex(Number(event.target.value))}
            className="min-h-9 w-full min-w-0 rounded-md border border-input bg-background px-2">
            {pages.map((page, i) => <option key={i} value={i}>{i + 1} · {page.type === "executive" ? `${page.page.title} · ${page.page.run.name}` : page.type === "original" ? `Prancha original · ${page.original.name}` : page.type === "drawing"
              ? `Detalhamento · ${page.run.name}`
              : page.type === "elevation" ? `Elevação ${page.interior ? "interna" : "frontal"} cotada · ${page.run.name}`
                : page.type === "installation" ? `Implantação e corte · ${page.run.name}`
                : `${TECHNICAL_PAGE_TITLES[page.page.kind]} · ${page.page.module.code}`}</option>)}
          </select>
        </label>
        {!executive && source.originalPrints.length > 0 && !moduleOnly && !selectedRun && <label className="flex w-full items-center gap-2 text-sm">
          <input type="checkbox" checked={includeOriginals} onChange={(event) => {
            setIncludeOriginals(event.target.checked); setPageIndex(0);
          }} />
          Incluir pranchas originais do Promob ({source.originalPrints.length})
        </label>}
        {runs.some((run) => run.walls?.length || run.floorOutlines?.length) && (
          <label className="flex w-full items-center gap-2 text-sm">
            <input type="checkbox" checked={showRoom} onChange={(event) => setShowRoom(event.target.checked)} />
            Mostrar paredes e piso nas perspectivas
          </label>
        )}
        {!executive && <label className="flex w-full items-center gap-2 text-sm">
          <input type="checkbox" checked={includeSchedules} onChange={(event) => {
            setIncludeSchedules(event.target.checked);
            setPageIndex(0);
          }} />
          Incluir pranchas de montagem por módulo
        </label>}
        {!executive && <label className="flex w-full items-center gap-2 text-sm">
          <input type="checkbox" checked={includeInstallation} onChange={(event) => {
            setIncludeInstallation(event.target.checked); setPageIndex(0);
          }} />
          Incluir pranchas de instalação
        </label>}
      </div>
      {!executive && includeSchedules && !moduleOnly && <label className="grid gap-1 rounded border border-border bg-card p-3 text-sm">
        Módulo para detalhar
        <select className="min-h-9 rounded border border-input bg-background px-2" value={assemblyModuleIndex}
          onChange={(event) => { setAssemblyModuleIndex(Number(event.target.value)); setPageIndex(0); }}>
          <option value={-1}>Todos os módulos</option>
          {source.book.modules.map((item, index) => <option value={index} key={item.id}>
            {item.code} · {item.label}
          </option>)}
        </select>
      </label>}
      <style>{sheetStyles}</style>
      <div className="grid min-w-0 items-start gap-3 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="overflow-x-auto rounded border border-border">
          <div className="min-w-[760px]">{activePage && renderPage(activePage, activeIndex, true)}</div>
        </div>
        {activeExecutive && <aside className="space-y-3 rounded border border-border bg-card p-3" aria-label="Informações da prancha">
          {!!activeExecutive.links.length && <section className="space-y-1">
            <h2 className="text-sm font-semibold">Pranchas relacionadas</h2>
            {activeExecutive.links.map(({ label, target }) => <button key={target} type="button"
              onClick={() => setPageIndex(indexById.get(target)! - 1)}
              className="block w-full rounded border px-2 py-1 text-left text-xs hover:bg-accent">
              {String(indexById.get(target)).padStart(2, "0")} · {label}
            </button>)}
          </section>}
          {activeExecutive.type === "overview" && <section className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <h2 className="text-sm font-semibold">Regras de cotagem do projeto</h2>
              {rulesChanged && <Button type="button" variant="outline" size="sm" onClick={() => setDisabledRules(DEFAULT_DISABLED_EXECUTIVE_RULES)}>
                Restaurar cotas padrão
              </Button>}
            </div>
            {EXECUTIVE_RULES.filter((rule) => rule.views.includes(activeExecutive.kind)).map((rule) => <label key={rule.id} className="flex items-start gap-2 text-xs" title={rule.description}>
              <input type="checkbox" checked={!disabledRules.includes(rule.id)} onChange={(event) => setDisabledRules(event.target.checked ? disabledRules.filter((id) => id !== rule.id) : [...disabledRules, rule.id])} />
              <span>{rule.name}</span>
            </label>)}
          </section>}
          {!!activeDimensions.length && <section className="max-h-80 space-y-2 overflow-y-auto border-t pt-2" aria-label="Valores das cotas">
            <h2 className="text-sm font-semibold">Conferir cotas no 3D</h2>
            {activeDimensions.map((d, i) => <button type="button" key={i} onClick={() => setInspected(d)}
              className="block w-full rounded border px-2 py-1 text-left text-xs hover:bg-accent">
              <strong>{d.label} mm</strong> · {d.description}
              <span className="block text-muted-foreground">{d.origin === "original" ? "Cota original" : d.origin === "declared" ? "Medida declarada no XML" : "Geometria importada"}</span>
            </button>)}
          </section>}
          {!!activeLayout?.pending.length && <section className="space-y-2 rounded border border-warning p-2" aria-label="Pendências de geometria">
            <h2 className="text-sm font-semibold">Peças a conferir no Promob</h2>
            {activeLayout.pending.map(({ id, label, issue }) => <p key={id} className="text-xs">
              <strong>{id} · {label}</strong><span className="block">{issue}</span>
            </p>)}
          </section>}
        </aside>}
      </div>
      {inspected?.evidence && <DimensionInspection dimension={inspected} scene={source.scene} onClose={() => setInspected(undefined)} />}
    </div>
  );
}
