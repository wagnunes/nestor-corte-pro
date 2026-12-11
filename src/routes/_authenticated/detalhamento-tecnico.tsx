import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { ChevronLeft, ChevronRight, FileUp, Printer } from "lucide-react";
import { PageHeader } from "@/components/cnc/AppShell";
import { TechnicalSheet, TECHNICAL_PAGE_TITLES } from "@/components/cnc/TechnicalSheet";
import { EMPTY_TECHNICAL_TITLE, TECHNICAL_TITLE_FIELDS } from "@/components/cnc/TechnicalTitleBlock";
import sheetStyles from "@/components/cnc/technical-sheet.css?inline";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { buildTechnicalBook, type TechnicalBook } from "@/lib/cnc/technical-detailing";
import { readPromobFile } from "@/lib/cnc/promob-3d";

export const Route = createFileRoute("/_authenticated/detalhamento-tecnico")({
  head: () => ({ meta: [{ title: "Detalhamento técnico — Nestor Corte Pro" }] }),
  component: TechnicalDetailing,
});

function TechnicalDetailing() {
  const input = useRef<HTMLInputElement>(null);
  const [book, setBook] = useState<TechnicalBook>();
  const [titleFields, setTitleFields] = useState(EMPTY_TECHNICAL_TITLE);
  const [moduleIndex, setModuleIndex] = useState(-1);
  const [pageIndex, setPageIndex] = useState(0);
  const [includeOperations, setIncludeOperations] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const selectedModule = book?.modules[moduleIndex];
  const pages = book?.pages.filter((page) =>
    (!selectedModule || page.module === selectedModule) && (includeOperations || page.kind !== "features"),
  ) ?? [];
  const activePage = pages[pageIndex];

  async function importFile(file?: File) {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    try {
      const features: Parameters<typeof buildTechnicalBook>[2][number][] = [];
      const scene = await readPromobFile(file, { onPreviewFeature: (feature, panelIndex) => features.push({ feature, panelIndex }) });
      const nextBook = buildTechnicalBook(scene, file.name, features);
      setBook(nextBook);
      setTitleFields({ ...EMPTY_TECHNICAL_TITLE, environment: nextBook.name });
      setModuleIndex(-1);
      setPageIndex(0);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível importar o projeto.");
    } finally {
      setBusy(false);
    }
  }

  function print() {
    if (!book || !pages.length) return;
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
          {pages.map((page, index) => <TechnicalSheet key={index} book={book} page={page} fields={titleFields} />)}
        </>,
      ));
      popup.addEventListener("pagehide", () => root.unmount(), { once: true });
      popup.setTimeout(() => {
        popup.focus();
        popup.print();
      }, 100);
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
      {!book ? (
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
            <label className="grid min-w-0 basis-full gap-1 text-sm sm:flex-1">
              Pranchas a visualizar e imprimir
              <select value={moduleIndex} onChange={(event) => { setModuleIndex(Number(event.target.value)); setPageIndex(0); }}
                className="min-h-9 w-full min-w-0 rounded-md border border-input bg-background px-2">
                <option value={-1}>Projeto completo</option>
                {book.modules.map((module, index) => <option value={index} key={module.id}>{module.label} ({module.panels.length} peças)</option>)}
              </select>
            </label>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="icon" disabled={pageIndex === 0}
                aria-label="Prancha anterior" onClick={() => setPageIndex(pageIndex - 1)}><ChevronLeft /></Button>
              <span className="min-w-16 px-1 text-center text-sm tabular-nums" aria-live="polite">{pageIndex + 1} / {pages.length}</span>
              <Button variant="outline" size="icon" disabled={pageIndex >= pages.length - 1}
                aria-label="Próxima prancha" onClick={() => setPageIndex(pageIndex + 1)}><ChevronRight /></Button>
            </div>
            <label className="grid min-w-0 flex-1 gap-1 text-sm">
              Ir para prancha
              <select value={pageIndex} onChange={(event) => setPageIndex(Number(event.target.value))}
                className="min-h-9 w-full min-w-0 rounded-md border border-input bg-background px-2">
                {pages.map((page, index) => <option key={index} value={index}>
                  {index + 1} · {TECHNICAL_PAGE_TITLES[page.kind]}{page.module && ` · ${page.module.label}`}
                </option>)}
              </select>
            </label>
            {book.pages.some((page) => page.kind === "features" && (!selectedModule || page.module === selectedModule)) && (
              <label className="flex w-full items-center gap-2 text-sm">
                <input type="checkbox" checked={includeOperations} onChange={(event) => {
                  setIncludeOperations(event.target.checked);
                  setPageIndex(0);
                }} />
                Incluir pranchas de furos, dobradiças e usinagens
              </label>
            )}
          </div>
          <details className="rounded border border-border bg-card p-3">
            <summary className="cursor-pointer text-sm font-medium">Dados do carimbo</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="grid min-w-0 gap-1 text-sm">
                Marca no carimbo
                <Input maxLength={40} value={titleFields.brand}
                  onChange={(event) => setTitleFields({ ...titleFields, brand: event.currentTarget.value })} />
              </label>
              {TECHNICAL_TITLE_FIELDS.map((field) => (
                <label key={field.key} className="grid min-w-0 gap-1 text-sm">
                  {field.label}
                  <Input type={"date" in field ? "date" : "text"} maxLength={field.limit} value={titleFields[field.key]}
                    onChange={(event) => setTitleFields({ ...titleFields, [field.key]: event.currentTarget.value })} />
                </label>
              ))}
            </div>
          </details>
          <style>{sheetStyles}</style>
          <div className="overflow-x-auto rounded border border-border">
            <div className="min-w-[760px]">
              {activePage && <TechnicalSheet book={book} page={activePage} fields={titleFields} />}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
