import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { ChevronLeft, ChevronRight, FileUp, Printer } from "lucide-react";
import { PageHeader } from "@/components/cnc/AppShell";
import { TechnicalSheet, TECHNICAL_PAGE_TITLES, type AssemblyInstructions } from "@/components/cnc/TechnicalSheet";
import { TechnicalInstallationSheet } from "@/components/cnc/TechnicalInstallationSheet";
import { TechnicalPromobSheet } from "@/components/cnc/TechnicalPromobSheet";
import { EMPTY_TECHNICAL_TITLE, TECHNICAL_TITLE_FIELDS, type TechnicalTitleFields } from "@/components/cnc/TechnicalTitleBlock";
import sheetStyles from "@/components/cnc/technical-sheet.css?inline";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { readTechnicalPromob, technicalEnvironment } from "@/lib/cnc/promob-print";
import { PRINT_VIEW_NAMES, type GeneratedPrintView } from "@/lib/cnc/promob-print-geometry";
import { fetchNestingTextures } from "@/lib/cnc/material-textures";
import { resolveSceneAppearance } from "@/lib/cnc/scene-appearance";
import type { Promob3DPart, Promob3DScene } from "@/lib/cnc/promob-3d";
import type { AssemblyRun } from "@/lib/cnc/technical-assembly";
import type { TechnicalPage } from "@/lib/cnc/technical-detailing";

export const Route = createFileRoute("/_authenticated/detalhamento-tecnico")({
  head: () => ({ meta: [{ title: "Detalhamento técnico — Nestor Corte Pro" }] }),
  component: TechnicalDetailing,
});

type AssemblyPage =
  | { type: "drawing"; run: AssemblyRun; view: GeneratedPrintView }
  | { type: "installation"; run: AssemblyRun; pointOffset: number }
  | { type: "schedule"; run: AssemblyRun; page: Extract<TechnicalPage, { kind: "panels" | "features" }> };

function getPages(runs: AssemblyRun[], bookPages: TechnicalPage[], options: {
  schedules: boolean; installation: boolean; moduleId?: string;
}): AssemblyPage[] {
  return runs.flatMap((run, index) => {
    const views: GeneratedPrintView[] = index === 0 ? ["cover", "front", "detail"] : ["front", "detail"];
    const drawings: AssemblyPage[] = views.map((view) => ({ type: "drawing", run, view }));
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

function TechnicalDetailing() {
  const input = useRef<HTMLInputElement>(null);
  const importing = useRef(false);
  const [source, setSource] = useState<Awaited<ReturnType<typeof readTechnicalPromob>>>();
  const [appearance, setAppearance] = useState<{ parts: Map<Promob3DPart, Promob3DPart>; textures: Promob3DScene["textures"] }>();
  const [fields, setFields] = useState<TechnicalTitleFields>(EMPTY_TECHNICAL_TITLE);
  const [logo, setLogo] = useState<string>();
  const [runIndex, setRunIndex] = useState(-1);
  const [pageIndex, setPageIndex] = useState(0);
  const [showRoom, setShowRoom] = useState(true);
  const [includeSchedules, setIncludeSchedules] = useState(false);
  const [includeInstallation, setIncludeInstallation] = useState(false);
  const [assemblyModuleIndex, setAssemblyModuleIndex] = useState(-1);
  const [instructions, setInstructions] = useState<Record<string, AssemblyInstructions>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const selectedRun = source?.runs[runIndex];
  const selectedModule = source?.book.modules[assemblyModuleIndex];
  const pages = source ? getPages(source.runs, source.book.pages, {
    schedules: includeSchedules, installation: includeInstallation, ...(selectedModule && { moduleId: selectedModule.id }),
  }).filter((page) => !selectedRun || page.run === selectedRun) : [];
  const activePage = pages[pageIndex];

  async function importFile(file?: File) {
    if (!file || importing.current) return;
    importing.current = true;
    setBusy(true);
    setError("");
    try {
      const imported = await readTechnicalPromob(file);
      setSource(imported);
      setAppearance(undefined);
      setFields({
        ...EMPTY_TECHNICAL_TITLE, ...imported.clientFields, project: file.name.replace(/\.promob$/i, ""),
        environment: technicalEnvironment(imported.book.name, file.name),
      });
      setRunIndex(-1);
      setAssemblyModuleIndex(-1);
      setInstructions({});
      setPageIndex(0);
      try {
        const catalog = await fetchNestingTextures();
        const rendered = await resolveSceneAppearance(imported.scene, catalog);
        setAppearance({
          parts: new Map(imported.scene.parts.map((part, i) => [part, rendered.parts[i]!])),
          textures: rendered.textures,
        });
      } catch {
        // The scene geometry and its measurements remain available without the material catalog.
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível importar o projeto.");
    } finally {
      importing.current = false;
      setBusy(false);
    }
  }

  async function loadLogo(file: File | undefined) {
    if (!file) return;
    setError("");
    if (!["image/png", "image/jpeg"].includes(file.type) || file.size > 2 * 1024 * 1024) {
      setError("Escolha uma imagem PNG ou JPEG de até 2 MB para o logotipo.");
      return;
    }
    try {
      const bitmap = await createImageBitmap(file);
      bitmap.close();
      const bytes = new Uint8Array(await file.arrayBuffer());
      let raw = "";
      for (let i = 0; i < bytes.length; i += 0x4000) raw += String.fromCharCode(...bytes.subarray(i, i + 0x4000));
      setLogo(`data:${file.type};base64,${btoa(raw)}`);
    } catch {
      setError("Não foi possível ler o logotipo.");
    }
  }

  function renderPage(page: AssemblyPage, index: number) {
    const info = {
      subject: page.type === "schedule" ? `${page.page.module.code} · ${page.page.module.label}` : page.run.name,
      number: index + 1, total: pages.length,
    };
    if (page.type === "schedule") return <TechnicalSheet key={index} page={page.page} fields={fields} logo={logo}
      info={info} instructions={instructions[page.page.module.id]} />;
    if (page.type === "installation") return <TechnicalInstallationSheet key={index} run={page.run} fields={fields}
      logo={logo} info={info} pointOffset={page.pointOffset} />;
    return <TechnicalPromobSheet key={index} run={page.run} kind={page.view} fields={fields} logo={logo}
      textures={appearance?.textures} materials={appearance?.parts} showRoom={showRoom} info={info} />;
  }

  function print() {
    if (!source || !pages.length) return;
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
          {pages.map(renderPage)}
        </>,
      ));
      popup.addEventListener("pagehide", () => root.unmount(), { once: true });
      const images = Array.from(popup.document.images);
      for (const texture of Object.values(appearance?.textures ?? {})) {
        const image = popup.document.createElement("img");
        image.src = texture.image;
        images.push(image);
      }
      void Promise.allSettled(images.map((image) => image.decode())).then(() => {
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
        description="Importe um projeto .promob para gerar vistas e cotas de montagem em A4 paisagem."
        actions={<div className="flex flex-wrap gap-2">
          <input ref={input} type="file" accept=".promob" className="hidden" onChange={(event) => {
            void importFile(event.currentTarget.files?.[0]);
            event.currentTarget.value = "";
          }} />
          <Button variant="outline" disabled={busy} onClick={() => input.current?.click()}>
            <FileUp />{busy ? "Gerando pranchas…" : "Importar .promob"}
          </Button>
          <Button disabled={!pages.length || busy} onClick={print}><Printer />Imprimir / PDF</Button>
        </div>}
      />
      {error && <p className="rounded border border-destructive/50 p-3 text-sm" role="alert">{error}</p>}
      {source?.warning && <p className="rounded border border-warning/50 p-3 text-sm" role="status">{source.warning}</p>}
      {!source ? (
        <button type="button" disabled={busy} onClick={() => input.current?.click()}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => { event.preventDefault(); void importFile(event.dataTransfer.files[0]); }}
          className="flex min-h-64 w-full flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-border bg-card px-4 text-center hover:border-primary">
          <FileUp className="mb-1 size-8 text-muted-foreground" />
          <span className="font-medium">{busy ? "Gerando pranchas…" : "Arraste um arquivo .promob ou clique para escolher"}</span>
        </button>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3 rounded border border-border bg-card p-3">
            <label className="grid min-w-0 basis-full gap-1 text-sm sm:flex-1">
              Conjuntos para visualizar e imprimir
              <select value={runIndex} onChange={(event) => { setRunIndex(Number(event.target.value)); setPageIndex(0); }}
                className="min-h-9 w-full min-w-0 rounded-md border border-input bg-background px-2">
                <option value={-1}>Projeto completo</option>
                {source.runs.map((run, index) => <option value={index} key={run.name}>{run.name} ({run.modules.length} módulos)</option>)}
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
                {pages.map((page, i) => <option key={i} value={i}>{i + 1} · {page.type === "drawing"
                  ? `${PRINT_VIEW_NAMES[page.view]} · ${page.run.name}`
                  : page.type === "installation" ? `Implantação e corte · ${page.run.name}`
                    : `${TECHNICAL_PAGE_TITLES[page.page.kind]} · ${page.page.module.code}`}</option>)}
              </select>
            </label>
            {source.runs.some((run) => run.walls?.length || run.floorOutlines?.length) && (
              <label className="flex w-full items-center gap-2 text-sm">
                <input type="checkbox" checked={showRoom} onChange={(event) => setShowRoom(event.target.checked)} />
                Mostrar paredes e piso nas perspectivas
              </label>
            )}
            <label className="flex w-full items-center gap-2 text-sm">
              <input type="checkbox" checked={includeSchedules} onChange={(event) => {
                setIncludeSchedules(event.target.checked);
                setPageIndex(0);
              }} />
              Incluir pranchas de montagem por módulo
            </label>
            <label className="flex w-full items-center gap-2 text-sm">
              <input type="checkbox" checked={includeInstallation} onChange={(event) => {
                setIncludeInstallation(event.target.checked); setPageIndex(0);
              }} />
              Incluir planta e corte de instalação
            </label>
          </div>
          {includeSchedules && <details className="rounded border border-border bg-card p-3">
            <summary className="cursor-pointer text-sm font-medium">Instruções de montagem</summary>
            <div className="mt-3 space-y-3">
              <label className="grid gap-1 text-sm">
                Módulo para detalhar
                <select className="min-h-9 rounded border border-input bg-background px-2" value={assemblyModuleIndex}
                  onChange={(event) => { setAssemblyModuleIndex(Number(event.target.value)); setPageIndex(0); }}>
                  <option value={-1}>Todos os módulos</option>
                  {source.book.modules.map((item, index) => <option value={index} key={item.id}>
                    {item.code} · {item.label}
                  </option>)}
                </select>
              </label>
              {selectedModule && ([
                ["start", "Ponto de partida", 90],
                ["steps", "Sequência de montagem, até 8 etapas, uma por linha", 580],
                ["notes", "Ferragens, fixações e observações confirmadas", 200],
              ] as const).map(([key, label, max]) => (
                <label key={key} className="grid gap-1 text-sm">
                  {label}
                  <textarea className="rounded border border-input bg-background p-2" maxLength={max}
                    rows={key === "steps" ? 4 : 2} value={instructions[selectedModule.id]?.[key] ?? ""}
                    onChange={(event) => {
                      const raw = event.currentTarget.value;
                      const value = key === "steps" ? raw.split("\n").slice(0, 8).join("\n") : raw;
                      const id = selectedModule.id;
                      setInstructions((previous) => ({
                        ...previous,
                        [id]: { start: "", steps: "", notes: "", ...previous[id], [key]: value },
                      }));
                    }} />
                </label>
              ))}
            </div>
          </details>}
          <details className="rounded border border-border bg-card p-3">
            <summary className="cursor-pointer text-sm font-medium">Dados do carimbo</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {TECHNICAL_TITLE_FIELDS.map((field) => (
                <label key={field.key} className="grid min-w-0 gap-1 text-sm">
                  {field.label}
                  <Input type={"date" in field ? "date" : "text"} maxLength={field.limit} value={fields[field.key]}
                    onChange={(event) => {
                      const value = event.currentTarget.value;
                      setFields((previous) => ({ ...previous, [field.key]: value }));
                    }} />
                </label>
              ))}
              <label className="grid min-w-0 gap-1 text-sm">
                Logotipo do carimbo
                <Input type="file" accept="image/png,image/jpeg" onChange={(event) => {
                  void loadLogo(event.currentTarget.files?.[0]);
                  event.currentTarget.value = "";
                }} />
              </label>
              {logo && <Button className="self-end" variant="outline" onClick={() => setLogo(undefined)}>Remover logotipo</Button>}
            </div>
          </details>
          <style>{sheetStyles}</style>
          <div className="overflow-x-auto rounded border border-border">
            <div className="min-w-[760px]">{activePage && renderPage(activePage, pageIndex)}</div>
          </div>
        </>
      )}
    </div>
  );
}
