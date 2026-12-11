import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { generatedPrintLayout, PRINT_VIEW_NAMES, type GeneratedPrintView } from "@/lib/cnc/promob-print-geometry";
import type { TechnicalPage } from "@/lib/cnc/technical-detailing";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { ChevronLeft, ChevronRight, FileUp, Printer } from "lucide-react";
import { PageHeader } from "@/components/cnc/AppShell";
import { TechnicalSheet, TECHNICAL_PAGE_TITLES } from "@/components/cnc/TechnicalSheet";
import { TechnicalPromobSheet } from "@/components/cnc/TechnicalPromobSheet";
import { EMPTY_TECHNICAL_TITLE, TECHNICAL_TITLE_FIELDS, type TechnicalTitleFields } from "@/components/cnc/TechnicalTitleBlock";
import sheetStyles from "@/components/cnc/technical-sheet.css?inline";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { readTechnicalPromob, type PromobPrintPage } from "@/lib/cnc/promob-print";

export const Route = createFileRoute("/_authenticated/detalhamento-tecnico")({
  head: () => ({ meta: [{ title: "Detalhamento técnico — Nestor Corte Pro" }] }),
  component: TechnicalDetailing,
});

function TechnicalDetailing() {
  const input = useRef<HTMLInputElement>(null);
  const [source, setSource] = useState<Awaited<ReturnType<typeof readTechnicalPromob>>>();
  const [mode, setMode] = useState<"native" | "generated">("generated");
  const [titleOverrides, setTitleOverrides] = useState<Partial<TechnicalTitleFields>>({});
  const [moduleIndex, setModuleIndex] = useState(-1);
  const [pageIndex, setPageIndex] = useState(0);
  const [generatedView, setGeneratedView] = useState<GeneratedPrintView>("front");
  const [includeSchedules, setIncludeSchedules] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const book = source?.book;
  const native = mode === "native" && !!source?.pages.length;
  const selectedModule = book?.modules[moduleIndex];
  const pages = book?.pages.filter((page) =>
    (!selectedModule || page.module === selectedModule) && (includeSchedules || page.kind === "overview" || page.kind === "views"),
  ) ?? [];
  const activePage = pages[pageIndex];
  const nativePage = native ? source.pages[pageIndex] : undefined;
  const pageCount = native ? source.pages.length : pages.length;

  const defaultLogo = source?.pages[0]?.logo;

  function fieldsFor(page?: PromobPrintPage, generatedEnvironment?: string): TechnicalTitleFields {
    return {
      ...EMPTY_TECHNICAL_TITLE,
      client: page ? "" : source?.pages[0]?.fields.client ?? source?.clientName ?? "",
      environment: page ? "" : generatedEnvironment ?? book?.name ?? "",
      ...page?.fields,
      ...titleOverrides,
    };
  }
  const titleFields = fieldsFor(nativePage, activePage?.module?.label);
  const importedLogo = native ? nativePage?.logo : defaultLogo;

  async function importFile(file?: File) {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    try {
      const imported = await readTechnicalPromob(file);
      setSource(imported);
      setMode(imported.pages.length ? "native" : "generated");
      setTitleOverrides({});
      setModuleIndex(-1);
      setPageIndex(0);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível importar o projeto.");
    } finally {
      setBusy(false);
    }
  }

  function renderGenerated(page: TechnicalPage, index: number) {
    if (!book || !source) return null;
    if (page.kind !== "overview" && page.kind !== "views") {
      return <TechnicalSheet key={index} page={page} fields={fieldsFor(undefined, page.module.label)} />;
    }
    const kind = page.kind === "overview" ? "iso" : generatedView;
    const panels = (page.module?.panels ?? book.panels).map(({ part }) => part);
    const geometry = generatedPrintLayout(panels, kind);
    const name = page.module?.label ?? book.name;
    return <TechnicalPromobSheet key={index}
      page={{ id: String(index), name, fields: {}, ...geometry, ...(defaultLogo && { logo: defaultLogo }) }}
      scene={{ parts: panels, partRefs: [], labels: [] }}
      fields={fieldsFor(undefined, name)}
      useImportedLogo={titleOverrides.brand === undefined} />;
  }

  function print() {
    if (!book || !source || !pageCount) return;
    setError("");
    const popup = window.open("", "_blank");
    if (!popup) {
      setError("Permita pop-ups para imprimir as pranchas ou salvar em PDF.");
      return;
    }
    try {
      popup.opener = null;
      popup.document.documentElement.lang = "pt-BR";
      popup.document.title = `Detalhamento técnico — ${book.name}`;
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
          {native ? source.pages.map((page) => (
            <TechnicalPromobSheet key={page.id} page={page} scene={source.scene} fields={fieldsFor(page)}
              useImportedLogo={titleOverrides.brand === undefined} />
          )) : pages.map(renderGenerated)}
        </>,
      ));
      popup.addEventListener("pagehide", () => root.unmount(), { once: true });
      void Promise.allSettled(Array.from(popup.document.images, (image) => image.decode())).then(() => {
        if (popup.closed) return;
        popup.focus();
        popup.print();
      });
    } catch {
      popup.close();
      setError("Não foi possível preparar as pranchas para impressão.");
    }
  }

  return (
    <div className="min-w-0 space-y-4">
      <PageHeader title="Detalhamento técnico"
        description="Importe um projeto .promob para gerar pranchas de montagem com cotas e identificação das peças."
        actions={<div className="flex flex-wrap gap-2">
          <input ref={input} type="file" accept=".promob" className="hidden" onChange={(event) => {
            void importFile(event.currentTarget.files?.[0]);
            event.currentTarget.value = "";
          }} />
          <Button variant="outline" disabled={busy} onClick={() => input.current?.click()}>
            <FileUp />{busy ? "Lendo projeto…" : "Importar .promob"}
          </Button>
          <Button disabled={!book || busy} onClick={print}><Printer />Imprimir / PDF</Button>
        </div>}
      />
      {error && <p className="rounded border border-destructive/50 p-3 text-sm" role="alert">{error}</p>}
      {source?.issues.length ? <ul className="space-y-1 rounded border border-warning/50 p-3 text-sm" role="status">
        {source.issues.map((issue, index) => <li key={index}>{issue}</li>)}
      </ul> : null}
      {!book || !source ? (
        <button type="button" disabled={busy} onClick={() => input.current?.click()}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => { event.preventDefault(); void importFile(event.dataTransfer.files[0]); }}
          className="flex min-h-64 w-full flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-border bg-card px-4 text-center hover:border-primary">
          <FileUp className="mb-1 size-8 text-muted-foreground" />
          <span className="font-medium">{busy ? "Lendo projeto…" : "Arraste um arquivo .promob ou clique para escolher"}</span>
        </button>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3 rounded border border-border bg-card p-3">
            {source.pages.length > 0 && <label className="grid min-w-0 basis-full gap-1 text-sm sm:flex-1">
              Origem das pranchas
              <select value={mode} onChange={(event) => {
                setMode(event.target.value === "native" ? "native" : "generated");
                setPageIndex(0);
                setModuleIndex(-1);
              }} className="min-h-9 w-full min-w-0 rounded-md border border-input bg-background px-2">
                <option value="native">Salvas no Promob ({source.pages.length})</option>
                <option value="generated">Geradas pelo Nestor</option>
              </select>
            </label>}
            {!native && <label className="grid min-w-0 basis-full gap-1 text-sm sm:flex-1">
              Pranchas a visualizar e imprimir
              <select value={moduleIndex} onChange={(event) => { setModuleIndex(Number(event.target.value)); setPageIndex(0); }}
                className="min-h-9 w-full min-w-0 rounded-md border border-input bg-background px-2">
                <option value={-1}>Projeto completo</option>
                {book.modules.map((module, index) => <option value={index} key={module.id}>{module.label} ({module.panels.length} peças)</option>)}
              </select>
            </label>}
            <div className="flex items-center gap-1">
              <Button variant="outline" size="icon" disabled={pageIndex === 0}
                aria-label="Prancha anterior" onClick={() => setPageIndex(pageIndex - 1)}><ChevronLeft /></Button>
              <span className="min-w-16 px-1 text-center text-sm tabular-nums" aria-live="polite">{pageIndex + 1} / {pageCount}</span>
              <Button variant="outline" size="icon" disabled={pageIndex >= pageCount - 1}
                aria-label="Próxima prancha" onClick={() => setPageIndex(pageIndex + 1)}><ChevronRight /></Button>
            </div>
            <label className="grid min-w-0 flex-1 gap-1 text-sm">
              Ir para prancha
              <select value={pageIndex} onChange={(event) => setPageIndex(Number(event.target.value))}
                className="min-h-9 w-full min-w-0 rounded-md border border-input bg-background px-2">
                {native ? source.pages.map((page, index) => <option key={page.id} value={index}>
                  {index + 1} · {page.name}
                </option>) : pages.map((page, index) => <option key={index} value={index}>
                  {index + 1} · {TECHNICAL_PAGE_TITLES[page.kind]}{page.module && ` · ${page.module.label}`}
                </option>)}
              </select>
            </label>
            {!native && <>
              <label className="grid min-w-0 flex-1 gap-1 text-sm">
                Vista dos módulos
                <select value={generatedView} onChange={(event) => setGeneratedView(event.target.value as GeneratedPrintView)}
                  className="min-h-9 w-full min-w-0 rounded-md border border-input bg-background px-2">
                  {Object.entries(PRINT_VIEW_NAMES).map(([key, name]) => <option value={key} key={key}>{name}</option>)}
                </select>
              </label>
              <label className="flex w-full items-center gap-2 text-sm">
                <input type="checkbox" checked={includeSchedules} onChange={(event) => {
                  setIncludeSchedules(event.target.checked);
                  setPageIndex(0);
                }} />
                Incluir listas de peças e operações
              </label>
            </>}
          </div>
          <details className="rounded border border-border bg-card p-3">
            <summary className="cursor-pointer text-sm font-medium">Dados do carimbo</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="grid min-w-0 gap-1 text-sm">
                Marca no carimbo
                <Input maxLength={40} value={importedLogo && titleOverrides.brand === undefined ? "" : titleFields.brand}
                  placeholder={importedLogo ? "Logotipo importado" : undefined}
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    setTitleOverrides((previous) => {
                      if (value) return { ...previous, brand: value };
                      const { brand: _brand, ...rest } = previous;
                      return rest;
                    });
                  }} />
              </label>
              {TECHNICAL_TITLE_FIELDS.map((field) => (
                <label key={field.key} className="grid min-w-0 gap-1 text-sm">
                  {field.label}
                  <Input type={"date" in field ? "date" : "text"} maxLength={field.limit} value={titleFields[field.key]}
                    onChange={(event) => {
                      const value = event.currentTarget.value;
                      setTitleOverrides((previous) => ({ ...previous, [field.key]: value }));
                    }} />
                </label>
              ))}
            </div>
          </details>
          <style>{sheetStyles}</style>
          <div className="overflow-x-auto rounded border border-border">
            <div className="min-w-[760px]">
              {nativePage ? <TechnicalPromobSheet page={nativePage} scene={source.scene} fields={titleFields}
                useImportedLogo={titleOverrides.brand === undefined} />
                : activePage && renderGenerated(activePage, pageIndex)}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
