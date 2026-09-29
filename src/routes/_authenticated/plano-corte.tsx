import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Download, Printer, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { PageHeader } from "@/components/cnc/AppShell";
import { useCnc } from "@/lib/cnc/store";
import { planHtml, sheetPlanSvg } from "@/lib/cnc/plan-sheet";
import { downloadBlob } from "@/lib/cnc/exporters";
import { round } from "@/lib/cnc/geometry";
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
  const { project, pieces, nesting } = useCnc();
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

  const openPdf = () => {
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

  const sheet = nesting.sheets[index]!;

  return (
    <div>
      <PageHeader
        title="Plano de corte"
        description="Diagrama por chapa no padrão de fábrica: cabeçalho técnico, cotas de cada peça, refilos e aproveitamento."
      />

      <div className="panel mb-4 flex flex-wrap items-center gap-2 p-3">
        <button
          onClick={() => setCurrent(Math.max(0, index - 1))}
          disabled={index === 0}
          className="flex items-center gap-1 rounded border border-border px-2 py-1.5 text-sm disabled:opacity-40"
        >
          <ChevronLeft className="size-4" /> Anterior
        </button>
        <span className="num text-sm">
          {sheetName(sheet)} · {sheet.items.length} peças · {round(sheet.utilization, 2)}%
        </span>
        <button
          onClick={() => setCurrent(Math.min(total - 1, index + 1))}
          disabled={index >= total - 1}
          className="flex items-center gap-1 rounded border border-border px-2 py-1.5 text-sm disabled:opacity-40"
        >
          Próxima <ChevronRight className="size-4" />
        </button>

        <label className="flex cursor-pointer items-center gap-2 rounded border border-border px-2 py-1.5 text-sm">
          <input type="checkbox" checked={showOps} onChange={(e) => setShowOps(e.target.checked)} />
          Furos e rasgos
        </label>
        <label className="flex cursor-pointer items-center gap-2 rounded border border-border px-2 py-1.5 text-sm">
          <input type="checkbox" checked={showBanding} onChange={(e) => setShowBanding(e.target.checked)} />
          Fitas de borda
        </label>

        <div className="ml-auto flex flex-wrap gap-2">
          <button
            onClick={openPdf}
            className="flex items-center gap-1.5 rounded border border-primary/60 bg-primary/10 px-3 py-1.5 text-sm text-primary hover:bg-primary/20"
          >
            <Printer className="size-4" /> Baixar / visualizar PDF
          </button>
          <button
            onClick={() =>
              downloadBlob(svg, `${sheetFileBase(sheet)}.svg`, "image/svg+xml;charset=utf-8")
            }
            className="flex items-center gap-1.5 rounded border border-border px-3 py-1.5 text-sm hover:border-primary/60"
          >
            <Download className="size-4" /> SVG desta chapa
          </button>
        </div>
      </div>

      <ZoomPan key={sheet.index} resetSignal={sheet.index}>
        <div className="mx-auto w-[900px]" dangerouslySetInnerHTML={{ __html: svg }} />
      </ZoomPan>
    </div>
  );
}

const MIN_ZOOM = 0.4;
const MAX_ZOOM = 12;

/** Visualizador com zoom (roda do mouse / pinch) ancorado no cursor e pan por arrasto. */
function ZoomPan({ children, resetSignal }: { children: React.ReactNode; resetSignal: number }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const dragRef = useRef<{ startX: number; startY: number; x: number; y: number } | null>(null);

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
    setView({ zoom: 1, x: 0, y: 0 });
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
    <div className="technical-print-preview relative p-3">
      <div
        ref={containerRef}
        className="technical-viewer__canvas h-[75vh] w-full touch-none"
        style={{ cursor: dragRef.current ? "grabbing" : "grab" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerLeave={endDrag}
      >
        <div
          style={{
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`,
            transformOrigin: "0 0",
          }}
        >
          {children}
        </div>
      </div>
      <div className="absolute right-5 top-5 flex flex-col gap-1">
        <button
          onClick={() => zoomButton(1.4)}
          title="Ampliar"
          className="rounded border border-border bg-background/90 p-2 text-foreground shadow hover:border-primary/60"
        >
          <ZoomIn className="size-4" />
        </button>
        <button
          onClick={() => zoomButton(1 / 1.4)}
          title="Reduzir"
          className="rounded border border-border bg-background/90 p-2 text-foreground shadow hover:border-primary/60"
        >
          <ZoomOut className="size-4" />
        </button>
        <button
          onClick={() => setView({ zoom: 1, x: 0, y: 0 })}
          title="Recentrar (ajustar à tela)"
          className="rounded border border-border bg-background/90 p-2 text-foreground shadow hover:border-primary/60"
        >
          <RotateCcw className="size-4" />
        </button>
      </div>
      <span className="pointer-events-none absolute bottom-5 left-5 rounded bg-background/90 px-2 py-1 text-xs text-muted-foreground shadow">
        {Math.round(view.zoom * 100)}% · arraste para mover · scroll para zoom
      </span>
    </div>
  );
}
