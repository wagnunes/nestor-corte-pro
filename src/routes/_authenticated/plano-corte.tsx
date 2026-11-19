import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Download, Printer, Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import { useAccount } from "@/lib/use-account";
import { OPERATOR_PLAN_CODE } from "@/lib/operator-plan";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/cnc/AppShell";
import { useCnc } from "@/lib/cnc/store";
import { planHtml, sheetPlanSvg } from "@/lib/cnc/plan-sheet";
import { downloadBlob } from "@/lib/cnc/exporters";
import { round } from "@/lib/cnc/geometry";
import { pieceOriginCoordinate, SHEET_ORIGIN_LABELS } from "@/lib/cnc/coordinates";
import { sheetFileBase, sheetName } from "@/lib/cnc/sheet-naming";

export const Route = createFileRoute("/_authenticated/plano-corte")({
  head: () => ({
    meta: [
      { title: "Plano de corte — CNC NEST PRO" },
      {
        name: "description",
        content:
          "Visualizador do diagrama de corte por chapa no padrão de fábrica, com cotas por peça, refilos, aproveitamento e download em PDF.",
      },
      { property: "og:title", content: "Plano de corte — CNC NEST PRO" },
      {
        property: "og:description",
        content: "Diagrama de corte de peças em chapa de MDF com cabeçalho técnico e exportação em PDF.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: PlanoCortePage,
});

function PlanoCortePage() {
  const { project, pieces, nesting, nestingStale } = useCnc();
  const account = useAccount();
  const isOperator = account.data?.subscription?.plan?.code === OPERATOR_PLAN_CODE && !account.data?.isPlatformAdmin;
  const [current, setCurrent] = useState(0);
  const [showOps, setShowOps] = useState(true);
  const [showBanding, setShowBanding] = useState(true);
  const total = nesting?.sheets.length ?? 0;
  const index = Math.min(current, Math.max(total - 1, 0));

  const svg = useMemo(() => {
    const sheet = nesting?.sheets[index];
    if (!nesting || !sheet) return "";
    return sheetPlanSvg(project, pieces, sheet, total, { showOperations: showOps, showBanding });
  }, [nesting, index, project, pieces, total, showOps, showBanding]);
  const svgDimensions = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  const planAspect = svgDimensions ? `${svgDimensions[1]} / ${svgDimensions[2]}` : "1 / 1.5";

  const openPdf = () => {
    if (nestingStale) { toast.error("Plano desatualizado. Reprocesse o Nesting antes de exportar."); return; }
    if (!nesting) return;
    const html = planHtml(project, pieces, nesting, { showOperations: showOps, showBanding });
    const w = window.open("", "_blank");
    if (!w) {
      downloadBlob(html, "PLANO_DE_CORTE.html", "text/html;charset=utf-8");
      toast.message("Pop-up bloqueado — arquivo baixado em HTML (imprima como PDF).");
      return;
    }
    w.document.write(html);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 500);
  };

  if (!nesting || total === 0) {
    return (
      <div>
        <PageHeader title="Plano de corte" description="Diagrama de corte de peças em chapa de madeira." />
        <p className="panel p-4 text-sm text-muted-foreground">
          Execute o nesting para gerar o plano de corte das chapas.
        </p>
      </div>
    );
  }

  const sheet = nesting.sheets[index];
  if (!sheet) return null;

  return (
    <div className="sheet-workspace-page flex min-h-0 flex-col">
      <PageHeader title="Plano de corte" />
      <div className="sheet-workspace grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(220px,250px)_minmax(0,1fr)_minmax(280px,320px)]">
        <aside className="sheet-workspace-side min-w-0 space-y-3 overflow-y-auto pr-1" aria-label="Informações das chapas">
          <section className="border-b border-border pb-3">
            <h2 className="tech-label mb-2">Chapas do plano</h2>
            <div className="space-y-1.5">{nesting.sheets.map((s, i) => (
              <Button key={s.index} variant="outline" onClick={() => setCurrent(i)} aria-current={i === index ? "true" : undefined}
                className={`h-auto w-full min-w-0 justify-start whitespace-normal px-2.5 py-2 text-left ${i === index ? "border-primary bg-primary/10" : ""}`}>
                <span className="min-w-0 w-full"><span className="num block break-words text-xs font-semibold">{sheetName(s)}</span>
                  <span className="num mt-1 block text-xs text-muted-foreground">{s.width} × {s.height} mm · {s.items.length} peças</span>
                  <span className="num mt-0.5 block text-xs text-muted-foreground">{s.material || "NÃO INFORMADO"} · {s.thickness == null ? "NÃO INFORMADO" : `${s.thickness} mm`}</span>
                  <span className="num mt-0.5 block text-xs text-primary">Aproveitamento {round(s.utilization, 2)}%</span></span>
              </Button>
            ))}</div>
          </section>
          <section className="border-b border-border pb-3"><h2 className="tech-label mb-2">Coordenadas · zero {SHEET_ORIGIN_LABELS[project.settings.cnc?.sheetOrigin ?? "bl"].toLowerCase()}</h2>
            <ul className="num space-y-0.5 text-xs">{sheet.items.map((it) => { const c = pieceOriginCoordinate(it, sheet, project.settings.cnc?.sheetOrigin ?? "bl"); return (
              <li key={it.instanceId} className="flex justify-between gap-2"><span className="truncate">{it.code}</span><span className="shrink-0 text-muted-foreground">X {round(c.x, 1)} · Y {round(c.y, 1)}</span></li>); })}</ul>
          </section>
          <section><h2 className="tech-label mb-2">Resumo do plano</h2><p className="num text-sm">{total} chapas · {nesting.totalPieces} peças posicionadas</p></section>
        </aside>
        <section className="sheet-workspace-center flex min-h-0 min-w-0 flex-col" aria-label="Visualização do plano">
          <ZoomPan key={sheet.index} resetSignal={sheet.index}>
            <div className="w-[900px] [&>svg]:block [&>svg]:h-full [&>svg]:w-full" style={{ aspectRatio: planAspect }} dangerouslySetInnerHTML={{ __html: svg }} />
          </ZoomPan>
        </section>
        <aside className="sheet-workspace-side min-w-0 space-y-4 overflow-y-auto pl-1" aria-label="Configurações do plano">
          <section className="border-b border-border pb-3"><h2 className="tech-label mb-3">Exibição</h2>
            <label className="flex items-center gap-2 py-2 text-sm"><input type="checkbox" checked={showOps} onChange={(e) => setShowOps(e.target.checked)} /> Furos e rasgos</label>
            <label className="flex items-center gap-2 py-2 text-sm"><input type="checkbox" checked={showBanding} onChange={(e) => setShowBanding(e.target.checked)} /> Fitas de borda</label>
          </section>
          <section className="space-y-2"><h2 className="tech-label mb-3">Exportar</h2>
            {!isOperator && <Button asChild variant="outline" className="w-full"><Link to="/marcacao-caneta">Gerar marcação com caneta</Link></Button>}
            <Button className="w-full" onClick={openPdf} disabled={nestingStale}><Printer className="size-4" /> Baixar / visualizar PDF</Button>
            {!isOperator && <Button variant="outline" className="w-full" disabled={nestingStale} onClick={() => downloadBlob(svg, `${sheetFileBase(sheet)}.svg`, "image/svg+xml;charset=utf-8")}><Download className="size-4" /> SVG desta chapa</Button>}
          </section>
        </aside>
      </div>
    </div>
  );
}

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 12;

/** Visualizador com zoom (roda do mouse / pinch) ancorado no cursor e pan por arrasto. */
function ZoomPan({ children, resetSignal }: { children: React.ReactNode; resetSignal: number }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const dragRef = useRef<{ startX: number; startY: number; x: number; y: number } | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  const fit = () => {
    const el = containerRef.current;
    const content = contentRef.current;
    if (!el || !content) return;
    const width = content.offsetWidth || 900;
    const height = content.offsetHeight || 1200;
    const zoom = Math.max(MIN_ZOOM, Math.min((el.clientWidth - 32) / width, (el.clientHeight - 32) / height));
    setView({ zoom, x: (el.clientWidth - width * zoom) / 2, y: (el.clientHeight - height * zoom) / 2 });
  };
  const fitRef = useRef(fit);
  fitRef.current = fit;

  const zoomAt = (clientX: number, clientY: number, next: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    setView((v) => {
      const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next));
      const k = z / v.zoom;
      return { zoom: z, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
    });
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => fitRef.current());
    observer.observe(el);
    requestAnimationFrame(() => fitRef.current());
    return () => observer.disconnect();
  }, [resetSignal]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1);
      zoomAtRef.current(e.clientX, e.clientY, viewRef.current.zoom * Math.exp(-dy * 0.0015));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);
  const zoomAtRef = useRef(zoomAt);
  zoomAtRef.current = zoomAt;

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = { startX: e.clientX, startY: e.clientY, x: viewRef.current.x, y: viewRef.current.y };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    setView((v) => ({ ...v, x: d.x + (e.clientX - d.startX), y: d.y + (e.clientY - d.startY) }));
  };
  const endDrag = () => {
    dragRef.current = null;
  };

  const zoomButton = (factor: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, viewRef.current.zoom * factor);
  };

  return (
    <div className="technical-print-preview technical-viewer relative flex min-h-0 flex-1 flex-col p-2">
      <div
        ref={containerRef}
        className="technical-viewer__canvas min-h-[520px] w-full flex-1 touch-none lg:min-h-0"
        style={{ cursor: dragRef.current ? "grabbing" : "grab" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerLeave={endDrag}
      >
        <div ref={contentRef}
          style={{
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`,
            transformOrigin: "0 0",
          }}
        >
          {children}
        </div>
      </div>
      <div className="absolute right-5 top-5 flex flex-col gap-1">
        <Button variant="outline" size="icon"
          onClick={() => zoomButton(1.4)}
          title="Ampliar"
          className="bg-background/90"
        >
          <ZoomIn className="size-4" />
        </Button>
        <Button variant="outline" size="icon"
          onClick={() => zoomButton(1 / 1.4)}
          title="Reduzir"
          className="bg-background/90"
        >
          <ZoomOut className="size-4" />
        </Button>
        <Button variant="outline" size="icon"
          onClick={fit}
          title="Ajustar à tela"
          aria-label="Ajustar à tela"
          className="bg-background/90"
        >
          <Maximize2 className="size-4" />
        </Button>
      </div>
      <span className="pointer-events-none absolute bottom-5 left-5 rounded bg-background/90 px-2 py-1 text-xs text-muted-foreground shadow">
        {Math.round(view.zoom * 100)}% · arraste para mover · scroll para zoom
      </span>
    </div>
  );
}
