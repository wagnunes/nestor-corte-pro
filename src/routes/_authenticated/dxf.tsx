import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/cnc/AppShell";
import { CoordinateAxes } from "@/components/cnc/CoordinateAxes";
import { sheetPointToSvg, svgPointToSheet } from "@/lib/cnc/coordinates";
import { generateSheetDxf } from "@/lib/cnc/dxf";
import { isMachiningFaceA } from "@/lib/cnc/active-face";
import { isSourceContourOperation } from "@/lib/cnc/contour-operations";
import { parseDxf, type DxfDocument } from "@/lib/cnc/dxf-parse";
import { round } from "@/lib/cnc/geometry";
import { useCnc } from "@/lib/cnc/store";
import { sheetName } from "@/lib/cnc/sheet-naming";
import { Button } from "@/components/ui/button";
import { Maximize2, Ruler, Upload } from "lucide-react";

export const Route = createFileRoute("/_authenticated/dxf")({
  head: () => ({
    meta: [
      { title: "Visualizador DXF — CNC NEST PRO" },
      {
        name: "description",
        content:
          "Visualizador DXF interno com zoom, pan, controle de layers e ferramenta de medição de distância, para conferência antes do Vectric Aspire.",
      },
      { property: "og:title", content: "Visualizador DXF — CNC NEST PRO" },
      { property: "og:description", content: "Abra e confira o DXF gerado, layer por layer, em escala 1:1." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DxfPage,
});

function DxfPage() {
  const { nesting, pieces, project } = useCnc();
  const [doc, setDoc] = useState<DxfDocument | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [view, setView] = useState({ scale: 0.25, tx: 20, ty: 20 });
  const [measure, setMeasure] = useState<{ a: { x: number; y: number } | null; b: { x: number; y: number } | null }>({
    a: null,
    b: null,
  });
  const [measuring, setMeasuring] = useState(false);
  const [cursor, setCursor] = useState({ x: 0, y: 0 });
  const [loadedSheet, setLoadedSheet] = useState<number | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ x: number; y: number; tx: number; ty: number } | null>(null);

  const loadFromNesting = (idx: number) => {
    const sheet = nesting?.sheets[idx];
    if (!sheet) return;
    const content = generateSheetDxf(sheet, pieces, project.settings);
    setDoc(parseDxf(content));
    setLoadedSheet(idx);
    toast.success(`DXF de ${sheetName(sheet)} carregado no visualizador.`);
  };

  // DXF do nesting é uma prévia DERIVADA do projeto. Quando a janela do
  // editor altera uma operação, atualizar a chapa visualizada automaticamente.
  // Um DXF externo aberto pelo usuário (loadedSheet === null) NÃO é sobrescrito.
  useEffect(() => {
    if (loadedSheet !== null) {
      const sheet = nesting?.sheets[loadedSheet];
      if (sheet) setDoc(parseDxf(generateSheetDxf(sheet, pieces, project.settings)));
    } else if (!doc && nesting?.sheets.length) {
      setLoadedSheet(0);
      setDoc(parseDxf(generateSheetDxf(nesting.sheets[0]!, pieces, project.settings)));
    }
    // doc é omitido para não reabrir o DXF externo no estado manual.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nesting, pieces, project.settings, loadedSheet]);

  const machiningSummary = useMemo(() => {
    if (loadedSheet === null) return null;
    const sheet = nesting?.sheets[loadedSheet];
    if (!sheet) return null;
    const byId = new Map(pieces.map((p) => [p.id, p]));
    let faceA = 0, faceB = 0, channelsA = 0;
    for (const item of sheet.items) {
      const piece = byId.get(item.pieceId);
      for (const op of piece?.operations ?? []) {
        if (isSourceContourOperation(op) || op.type === "REFERENCE") continue;
        if (isMachiningFaceA(op)) {
          faceA++;
          if (op.type === "CHANNEL" || op.type === "SLOT") channelsA++;
        } else faceB++;
      }
    }
    return { faceA, faceB, channelsA };
  }, [nesting, pieces, loadedSheet]);

  const fit = () => {
    const el = wrapRef.current;
    if (!doc || !el) return;
    const bw = doc.bounds.maxX - doc.bounds.minX || 1;
    const bh = doc.bounds.maxY - doc.bounds.minY || 1;
    const scale = Math.max(0.02, Math.min((el.clientWidth - 40) / bw, (el.clientHeight - 40) / bh));
    setView({ scale, tx: (el.clientWidth - bw * scale) / 2, ty: (el.clientHeight - bh * scale) / 2 });
  };
  const fitRef = useRef(fit);
  fitRef.current = fit;
  useEffect(() => {
    const el = wrapRef.current;
    if (!doc || !el) return;
    const observer = new ResizeObserver(() => fitRef.current());
    observer.observe(el);
    requestAnimationFrame(() => fitRef.current());
    return () => observer.disconnect();
  }, [doc]);

  const viewRef = useRef(view);
  viewRef.current = view;
  useEffect(() => {
    const el = wrapRef.current;
    if (!doc || !el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1);
      const next = Math.min(4, Math.max(0.02, viewRef.current.scale * Math.exp(-dy * 0.0015)));
      setView((v) => ({ scale: next, tx: px - (px - v.tx) * next / v.scale, ty: py - (py - v.ty) * next / v.scale }));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [doc]);

  const toModel = (clientX: number, clientY: number) => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const px = clientX - rect.left - view.tx;
    const py = clientY - rect.top - view.ty;
    const bh = doc ? doc.bounds.maxY : 0;
    const local = svgPointToSheet({ x: px / view.scale, y: py / view.scale }, bh);
    return { x: local.x + (doc?.bounds.minX ?? 0), y: local.y };
  };

  const layers = doc?.layers ?? [];
  const px = (v: number) => v * view.scale;
  const sx = (x: number) => px(x - (doc?.bounds.minX ?? 0));
  const sy = (y: number) => px(sheetPointToSvg({ x: 0, y }, doc?.bounds.maxY ?? 0).y);

  const distance = useMemo(() => {
    if (!measure.a || !measure.b) return null;
    return Math.hypot(measure.b.x - measure.a.x, measure.b.y - measure.a.y);
  }, [measure]);

  return (
    <div className="sheet-workspace-page flex min-h-0 flex-col">
      <PageHeader title="Visualizador DXF" />
      <div className="sheet-workspace grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(220px,250px)_minmax(0,1fr)_minmax(280px,320px)]">
        <aside className="sheet-workspace-side min-w-0 space-y-3 overflow-y-auto pr-1" aria-label="Informações das chapas">
          <section className="border-b border-border pb-3"><h2 className="tech-label mb-2">Chapas do plano</h2>
          {nesting ? <div className="space-y-1.5">{nesting.sheets.map((s, i) => (
            <Button key={s.index} variant="outline" aria-current={loadedSheet === i ? "true" : undefined} onClick={() => loadFromNesting(i)} className={`h-auto w-full min-w-0 justify-start whitespace-normal px-2.5 py-2 text-left ${loadedSheet === i ? "border-primary bg-primary/10" : ""}`}>
              <span className="min-w-0 w-full"><span className="num block break-words text-xs font-semibold">{sheetName(s)}</span>
                <span className="num mt-1 block text-xs text-muted-foreground">{s.width} × {s.height} mm · {s.items.length} peças</span>
                <span className="num mt-0.5 block text-xs text-muted-foreground">{s.material || "NÃO INFORMADO"} · {s.thickness == null ? "NÃO INFORMADO" : `${s.thickness} mm`}</span>
                <span className="num mt-0.5 block text-xs text-primary">Aproveitamento {round(s.utilization, 2)}%</span></span>
            </Button>
          ))}</div> : <p className="text-sm text-muted-foreground">Nenhuma chapa gerada.</p>}
          </section>
          {doc && <section className="num space-y-1 text-xs text-muted-foreground"><h2 className="tech-label mb-2">Arquivo carregado</h2><p>{doc.entities.length} entidades · {layers.length} layers</p><p>{round(doc.bounds.maxX - doc.bounds.minX, 1)} × {round(doc.bounds.maxY - doc.bounds.minY, 1)} mm</p>
            {machiningSummary && <>
              <p>Face A: {machiningSummary.faceA} operações (canais/rasgos: {machiningSummary.channelsA})</p>
              <p>Face B descartadas: {machiningSummary.faceB}</p>
              <p>Entidades DXF de canais/rasgos: {doc.entities.filter((e) =>
                e.layer === "04_CANAIS" || e.layer === "03_RASGOS").length}</p>
              {machiningSummary.channelsA > 0 && !doc.entities.some((e) =>
                e.layer === "04_CANAIS" || e.layer === "03_RASGOS") &&
                <p role="alert" className="font-semibold text-critical">Divergência: há canais na Face A do projeto, mas nenhum percurso correspondente neste DXF.</p>}
            </>}
          </section>}
        </aside>
        <section className="sheet-workspace-center flex min-h-0 min-w-0 flex-col" aria-label="Visualização do DXF">
        {!doc ? <div className="technical-viewer flex min-h-0 flex-1 items-center justify-center p-6 text-center text-sm text-muted-foreground">Nenhum DXF carregado. Gere o nesting ou abra um arquivo DXF existente.</div> : (
          <div className="technical-viewer flex min-h-0 flex-1 flex-col">
            <div className="technical-viewer__bar text-xs">
              <span className="num text-muted-foreground">X {round(cursor.x, 2)} / Y {round(cursor.y, 2)}{distance !== null && ` · Distância: ${round(distance, 2)} mm`}</span>
              <Button variant="outline" size="icon" title="Ajustar à tela" aria-label="Ajustar à tela" onClick={fit}><Maximize2 className="size-4" /></Button>
            </div>
            <div ref={wrapRef} className="technical-viewer__canvas min-h-[520px] w-full flex-1 touch-none lg:min-h-0"
              onPointerDown={(e) => {
                if (measuring) {
                  const p = toModel(e.clientX, e.clientY);
                  setMeasure((m) => (m.a && !m.b ? { ...m, b: p } : { a: p, b: null }));
                  return;
                }
                e.currentTarget.setPointerCapture(e.pointerId);
                dragRef.current = { x: e.clientX, y: e.clientY, tx: view.tx, ty: view.ty };
              }}
              onPointerMove={(e) => {
                setCursor(toModel(e.clientX, e.clientY));
                const d = dragRef.current;
                if (d) setView((v) => ({ ...v, tx: d.tx + (e.clientX - d.x), ty: d.ty + (e.clientY - d.y) }));
              }}
              onPointerUp={() => (dragRef.current = null)} onPointerCancel={() => (dragRef.current = null)} onPointerLeave={() => (dragRef.current = null)}>
              <CoordinateAxes className="bottom-3 left-3" />
              <svg className="absolute left-0 top-0 overflow-visible" width={px(doc.bounds.maxX - doc.bounds.minX)} height={px(doc.bounds.maxY - doc.bounds.minY)} style={{ transform: `translate(${view.tx}px, ${view.ty}px)` }}>
                {doc.entities.filter((e) => !hidden.has(e.layer)).map((e, i) => {
                  const stroke = layerColor(e.layer);
                  if (e.type === "CIRCLE" && e.points[0]) return <circle key={i} cx={sx(e.points[0].x)} cy={sy(e.points[0].y)} r={Math.max(0.6, px(e.radius ?? 0))} fill="none" stroke={stroke} strokeWidth={1} />;
                  if (e.type === "ARC" && e.points[0]) {
                    const c = e.points[0]; const r = e.radius ?? 0;
                    const a1 = ((e.startAngle ?? 0) * Math.PI) / 180; const a2 = ((e.endAngle ?? 0) * Math.PI) / 180;
                    const p1 = { x: c.x + r * Math.cos(a1), y: c.y + r * Math.sin(a1) }; const p2 = { x: c.x + r * Math.cos(a2), y: c.y + r * Math.sin(a2) };
                    const large = Math.abs((e.endAngle ?? 0) - (e.startAngle ?? 0)) > 180 ? 1 : 0;
                    return <path key={i} d={`M ${sx(p1.x)} ${sy(p1.y)} A ${px(r)} ${px(r)} 0 ${large} 0 ${sx(p2.x)} ${sy(p2.y)}`} fill="none" stroke={stroke} strokeWidth={1} />;
                  }
                  if (e.type === "TEXT" && e.points[0]) return <text key={i} x={sx(e.points[0].x)} y={sy(e.points[0].y)} fontSize={Math.max(7, px(e.height ?? 10))} fill={stroke} className="num">{e.text}</text>;
                  const pts = e.points.map((p) => `${sx(p.x)},${sy(p.y)}`).join(" ");
                  if (!pts) return null;
                  return e.type === "POLYLINE" && e.closed ? <polygon key={i} points={pts} fill="none" stroke={stroke} strokeWidth={1} /> : <polyline key={i} points={pts} fill="none" stroke={stroke} strokeWidth={1} />;
                })}
                {measure.a && <circle cx={sx(measure.a.x)} cy={sy(measure.a.y)} r={3} fill="var(--color-primary)" />}
                {measure.a && measure.b && <><line x1={sx(measure.a.x)} y1={sy(measure.a.y)} x2={sx(measure.b.x)} y2={sy(measure.b.y)} stroke="var(--color-primary)" strokeDasharray="4 3" /><circle cx={sx(measure.b.x)} cy={sy(measure.b.y)} r={3} fill="var(--color-primary)" /></>}
              </svg>
            </div>
          </div>
        )}
        </section>
        <aside className="sheet-workspace-side min-w-0 space-y-4 overflow-y-auto pl-1" aria-label="Configurações do DXF">
          <section className="border-b border-border pb-3"><h2 className="tech-label mb-3">Arquivo e ferramentas</h2>
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded border border-border bg-card px-3 py-2 text-sm hover:bg-secondary"><Upload className="size-4" /> Abrir arquivo DXF
              <input
                type="file"
                accept=".dxf"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const r = new FileReader();
                  r.onload = () => {
                    setDoc(parseDxf(String(r.result ?? "")));
                    setLoadedSheet(null);
                    toast.success(`${f.name} carregado.`);
                  };
                  r.readAsText(f);
                }}
              />
            </label>
            <Button variant={measuring ? "default" : "outline"} className="mt-2 w-full" onClick={() => setMeasuring((m) => !m)} aria-pressed={measuring}><Ruler className="size-4" /> Medir</Button>
          </section>
          {doc && <section className="border-b border-border pb-3">
            <h2 className="tech-label mb-2">Layers</h2>
            <ul className="space-y-1 text-xs">
              {layers.map((l) => (
                <li key={l}>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={!hidden.has(l)}
                      onChange={(e) =>
                        setHidden((prev) => {
                          const next = new Set(prev);
                          if (e.target.checked) next.delete(l);
                          else next.add(l);
                          return next;
                        })
                      }
                    />
                    <span className="inline-block size-2.5 rounded-sm" style={{ backgroundColor: layerColor(l) }} />
                    <span className="num">{l}</span>
                    <span className="ml-auto text-muted-foreground">
                      {doc.entities.filter((e) => e.layer === l).length}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <h2 className="tech-label mb-1 mt-4">Medição</h2>
            <p className="num text-xs text-muted-foreground">
              {measuring ? "Clique no ponto A e depois no ponto B." : "Ative a ferramenta Medir."}
            </p>
            {distance !== null && (
              <p className="num mt-1 text-sm text-primary">Distância: {round(distance, 2).toFixed(2)} mm</p>
            )}
          </section>}
        </aside>
      </div>
    </div>
  );
}

function layerColor(layer: string): string {
  if (layer.includes("FUROS")) return "var(--color-op-hole)";
  if (layer.includes("RASGOS") || layer.includes("CANAIS")) return "var(--color-op-slot)";
  if (layer.includes("POCKETS") || layer.includes("RECORTES")) return "var(--color-op-pocket)";
  if (layer.includes("MARCACOES")) return "var(--color-op-mark)";
  if (layer.includes("VEIO")) return "var(--color-op-grain)";
  if (layer.includes("CHAPA")) return "var(--color-muted-foreground)";
  if (layer.includes("IDENTIFICACAO")) return "var(--color-primary)";
  if (layer.includes("REFERENCIAS")) return "var(--color-muted-foreground)";
  return "var(--color-op-cut)";
}
