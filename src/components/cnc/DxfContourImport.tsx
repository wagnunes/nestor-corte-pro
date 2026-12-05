import { useRef, useState, type PointerEvent } from "react";
import { toast } from "sonner";
import type { Piece } from "@/lib/cnc/types";
import { DXF_UNITS, type DxfUnit } from "@/lib/cnc/dxf-import";
import {
  applyDxfContours, duplicateDxfSelectionIds, dxfContourBounds, dxfDepthIssue, existingDxfContourIds, parseDxfContoursForPiece,
  positionDxfContour, transformDxfGroup,
  type DxfContourCandidate, type DxfContourRole,
} from "@/lib/cnc/dxf-piece-contours";

type Row = {
  candidate: DxfContourCandidate;
  include: boolean;
  role: DxfContourRole;
  depth: number | null;
  offsetX: string;
  offsetY: string;
  original: DxfContourCandidate;
  replace: boolean;
};

type Drag = { pointerId: number; row: number; start: DOMPoint; inverse: DOMMatrix; x: number; y: number; moved: boolean };
const zeroOffset = { offsetX: "0", offsetY: "0" };
const mm = (value: number) => String(Number(value.toFixed(3)));

/** Importa contornos de um DXF para a peça aberta, com prévia e confirmação. */
export function DxfContourImport({ piece, onApply }: {
  piece: Piece;
  onApply: (patch: Pick<Piece, "operations" | "contour">) => void;
}) {
  const [file, setFile] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [fixedViewBox, setFixedViewBox] = useState<string | null>(null);
  const [source, setSource] = useState("");
  const [unit, setUnit] = useState<DxfUnit | "auto">("auto");
  const [unitLabel, setUnitLabel] = useState("");
  const [tolerance, setTolerance] = useState("0.02");
  const [layer, setLayer] = useState("");
  const [group, setGroup] = useState({x:"0",y:"0",angle:"0"});
  const drag = useRef<Drag | null>(null);
  const positioned = rows.map((row) => ({
    ...row,
    candidate: positionDxfContour(row.candidate, piece, { x: Number(row.offsetX), y: Number(row.offsetY) }),
  }));
  const duplicates = duplicateDxfSelectionIds(positioned.filter((row) => row.include));
  const canApply = duplicates.size === 0 && positioned.some((row) => row.include) &&
    !positioned.some((row) => row.include && row.candidate.blocked);

  function read(text: string, name: string, sourceUnit: DxfUnit | "auto", curveTolerance: number) {
    try {
      const r = parseDxfContoursForPiece(text, piece, {
        ...(sourceUnit === "auto" ? {} : { unit: sourceUnit }), curveTolerance,
      });
      setFile(name);
      setWarnings(r.warnings);
      setError(r.candidates.length ? null : "Nenhum contorno fechado encontrado no DXF.");
      setUnitLabel(`Unidade usada: ${DXF_UNITS[r.unit].label}${r.detectedUnit ? ` · detectada: ${DXF_UNITS[r.detectedUnit].label}` : ""}.`);
      setSelectedIndex(0);
      setLayer("");
      setRows(r.candidates.map((c) => ({
        candidate: c, original:c, include: !c.blocked && (c.suggestedRole === "OUTER_CUT" || !existingDxfContourIds(piece,c).length),
        role: c.suggestedRole, depth: c.depth, replace:false, ...zeroOffset,
      })));
    } catch (e) {
      setFile(name); setRows([]); setWarnings([]); setUnitLabel("");
      setError(`${name}: ${(e as Error).message}`);
    }
  }
  const load = async (f: File) => {
    try {
      if (f.size > 16 * 1024 * 1024) throw new Error("O limite do importador de contornos é 16 MB.");
      const text = await f.text();
      setSource(text); setUnit("auto"); setTolerance("0.02");
      read(text, f.name, "auto", 0.02);
    } catch (e) {
      setFile(null); setRows([]); setSource(""); setWarnings([]); setUnitLabel("");
      setError(`${f.name}: ${(e as Error).message}`);
    }
  };
  const close = () => {
    drag.current = null;
    setFixedViewBox(null);
    setFile(null); setRows([]); setWarnings([]); setError(null);
    setSource(""); setUnitLabel(""); setGroup({x:"0",y:"0",angle:"0"});
  };
  const patchRow = (i: number, p: Partial<Row>) => {
    setError(null);
    setRows((rs) => rs.map((r, k) => k === i ? { ...r, ...p } : r));
  };

  const apply = () => {
    try {
      const sel = positioned.filter((r) => r.include);
      if (!sel.length) return setError("Selecione ao menos um contorno.");
      if (!canApply) return setError("Reposicione os contornos fora dos limites ou desmarque-os.");
      const patch = applyDxfContours(piece, sel, file ?? "DXF");
      onApply(patch);
      const missing = sel.filter((r) => r.role !== "OUTER_CUT" && r.depth === null).length;
      toast.success(`${sel.length} contorno(s) importado(s). Refaça o nesting antes de exportar.`);
      if (missing) toast.warning(`${missing} recorte(s) sem profundidade: informe antes de fabricar.`);
      close();
    } catch (e) { setError((e as Error).message); }
  };

  const w = piece.width ?? 1, h = piece.height ?? 1;
  const pad = Math.max(w, h) * 0.04;
  const selected = rows[selectedIndex];
  const currentPoints = positioned[selectedIndex]?.candidate.points;
  const bounds = currentPoints?.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y))
    ? dxfContourBounds(currentPoints) : null;
  const left = Math.min(0, bounds?.minX ?? 0), right = Math.max(w, bounds?.maxX ?? w);
  const bottom = Math.min(0, bounds?.minY ?? 0), top = Math.max(h, bounds?.maxY ?? h);
  const viewBox = fixedViewBox ?? `${left - pad} ${h - top - pad} ${right - left + 2 * pad} ${top - bottom + 2 * pad}`;

  function startDrag(e: PointerEvent<SVGPolygonElement>, index: number) {
    if (e.button !== 0 || drag.current) return;
    const row = rows[index];
    const matrix = e.currentTarget.getScreenCTM();
    if (!row || !matrix || Math.abs(matrix.a * matrix.d - matrix.b * matrix.c) < 1e-12) return;
    e.preventDefault();
    const inverse = matrix.inverse();
    drag.current = {
      pointerId: e.pointerId, row: index, inverse,
      start: new DOMPoint(e.clientX, e.clientY).matrixTransform(inverse),
      x: Number(row.offsetX), y: Number(row.offsetY), moved: false,
    };
    setFixedViewBox(viewBox);
    setSelectedIndex(index);
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function moveDrag(e: PointerEvent<SVGSVGElement>) {
    const active = drag.current;
    if (!active || active.pointerId !== e.pointerId) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(active.inverse);
    if (!active.moved && p.x === active.start.x && p.y === active.start.y) return;
    active.moved = true;
    patchRow(active.row, { offsetX: mm(active.x + p.x - active.start.x), offsetY: mm(active.y + p.y - active.start.y) });
  }

  function endDrag(e: PointerEvent<SVGSVGElement>) {
    if (drag.current?.pointerId !== e.pointerId) return;
    if (e.type === "pointerup") moveDrag(e);
    drag.current = null;
    setFixedViewBox(null);
  }

  function centerSelected() {
    if (!selected) return;
    const b = dxfContourBounds(selected.candidate.points);
    if (![b.minX, b.minY, b.maxX, b.maxY].every(Number.isFinite)) return;
    patchRow(selectedIndex, { offsetX: mm((w - b.minX - b.maxX) / 2), offsetY: mm((h - b.minY - b.maxY) / 2) });
  }

  function mapLayer(value: string) {
    if (!value || !layer) return;
    const excluded = value === "HOLE" && rows.some((r) => r.candidate.layer === layer &&
      (r.candidate.circleDiameter === null || r.candidate.circleDiameter > 35 + 1e-6));
    setError(excluded ? "Apenas círculos de até Ø35 mm foram marcados como furação." : null);
    setRows((prev) => prev.map((r) => {
      if (r.candidate.layer !== layer) return r;
      if (value === "ignore") return {...r, include:false};
      const role = value as DxfContourRole;
      if (role === "HOLE" && (r.candidate.circleDiameter === null || r.candidate.circleDiameter > 35 + 1e-6))
        return {...r, include:false};
      return {...r,role,include:!r.candidate.blocked};
    }));
  }

  function moveGroup() {
    const selectedRows = positioned.filter((r) => r.include);
    try {
      const transformed = transformDxfGroup(selectedRows.map((r) => r.candidate), {x:Number(group.x),y:Number(group.y)}, Number(group.angle));
      const byId = new Map(transformed.map((c) => [c.id,c]));
      setRows((prev) => prev.map((r) => {
        const candidate = byId.get(r.candidate.id);
        return candidate ? {...r,candidate,...zeroOffset} : r;
      }));
      setGroup({x:"0",y:"0",angle:"0"}); setError(null);
    } catch (e) { setError((e as Error).message); }
  }

  return (
    <>
      <label className="cursor-pointer rounded border border-accent bg-accent/10 px-2 py-1 text-[10px] font-medium text-accent hover:bg-accent/20">
        Importar DXF de contornos
        <input type="file" accept=".dxf" className="sr-only" aria-label="Importar DXF de contornos"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void load(f); e.target.value = ""; }} />
      </label>
      {(file || error) && (
        <div role="dialog" aria-label="Importar DXF de contornos" className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="panel max-h-[90vh] w-full max-w-3xl overflow-auto p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="tech-label">Contornos DXF — {file ?? "arquivo"} → peça {piece.code} ({piece.width} × {piece.height} mm)</h3>
              <button onClick={close} className="text-xs text-muted-foreground hover:text-foreground">Fechar</button>
            </div>
            {file && (
              <div className="mb-3 flex flex-wrap items-end gap-2 text-xs">
                <label className="grid gap-1">Unidade do DXF
                  <select className="rounded border border-border bg-card p-1.5" value={unit}
                    onChange={(e) => setUnit(e.target.value as DxfUnit | "auto")}>
                    <option value="auto">Automática</option>
                    {Object.entries(DXF_UNITS).map(([key,value]) => <option key={key} value={key}>{value.label}</option>)}
                  </select>
                </label>
                <label className="grid gap-1">Tolerância de curva (mm)
                  <input className="w-28 rounded border border-border bg-card p-1.5" type="number" min={0.001} max={1}
                    step="any" value={tolerance} onChange={(e) => setTolerance(e.target.value)} />
                </label>
                <button type="button" disabled={!source} onClick={() => read(source,file,unit,Number(tolerance))}
                  className="rounded border border-border px-2 py-1.5">Recarregar prévia</button>
                <p className="w-full text-muted-foreground">{unitLabel}</p>
              </div>
            )}
            <p className="mb-3 text-xs text-muted-foreground">Arraste um contorno na prévia ou ajuste o deslocamento em X e Y. A origem da peça fica no canto inferior esquerdo.</p>
            {rows.length > 0 && (
              <svg viewBox={viewBox} aria-label="Prévia dos contornos na peça"
                onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}
                className="mb-3 h-64 w-full touch-none rounded border border-border bg-card">
                <g transform={`translate(0 ${h}) scale(1 -1)`}>
                  <rect x={0} y={0} width={w} height={h} fill="none" stroke="currentColor" strokeOpacity={0.5} strokeWidth={Math.max(w, h) / 400} />
                  {piece.contour?.length ? <polygon points={piece.contour.map((p) => `${p.x},${p.y}`).join(" ")}
                    fill="none" stroke="currentColor" strokeOpacity={0.65} vectorEffect="non-scaling-stroke" /> : null}
                  {positioned.map((r, i) => ({ r, i }))
                    .filter(({r}) => r.candidate.points.every(({x,y}) => Number.isFinite(x) && Number.isFinite(y)))
                    .sort((a, b) => b.r.candidate.area - a.r.candidate.area).map(({ r, i }) => (
                    <polygon key={r.candidate.id} points={r.candidate.points.map((p) => `${p.x},${p.y}`).join(" ")}
                      onPointerDown={(e) => startDrag(e, i)} pointerEvents="all"
                      className="cursor-grab active:cursor-grabbing"
                      aria-label={`Contorno ${i + 1}`}
                      fill={r.candidate.blocked ? "rgba(239,68,68,.15)" : r.include ? (r.role === "OUTER_CUT" ? "rgba(124,199,255,.12)" : "rgba(243,201,122,.25)") : "none"}
                      stroke={r.candidate.blocked ? "#ef4444" : r.role === "OUTER_CUT" ? "#7CC7FF" : "#F3C97A"}
                      strokeDasharray={r.include ? undefined : "4 4"} vectorEffect="non-scaling-stroke" strokeWidth={i === selectedIndex ? 3 : 1.5} />
                  ))}
                </g>
              </svg>
            )}
            {selected && (
              <fieldset className="mb-3 flex flex-wrap items-end gap-2 rounded border border-border p-2">
                <legend className="px-1 text-xs font-medium">Posição do contorno {selectedIndex + 1}</legend>
                {bounds && <p className="w-full text-xs text-muted-foreground">
                  Dimensões na prévia {mm(bounds.maxX - bounds.minX)} × {mm(bounds.maxY - bounds.minY)} mm
                </p>}
                <label className="grid gap-1 text-xs">Deslocamento X (mm)
                  <input type="number" step="any" value={selected.offsetX} onChange={(e) => patchRow(selectedIndex, { offsetX: e.target.value })}
                    className="w-28 rounded border border-border bg-card p-1.5" />
                </label>
                <label className="grid gap-1 text-xs">Deslocamento Y (mm)
                  <input type="number" step="any" value={selected.offsetY} onChange={(e) => patchRow(selectedIndex, { offsetY: e.target.value })}
                    className="w-28 rounded border border-border bg-card p-1.5" />
                </label>
                <button type="button" onClick={centerSelected} className="rounded border border-border px-2 py-1.5 text-xs">Centralizar na peça</button>
                <button type="button" onClick={() => patchRow(selectedIndex, {candidate:selected.original,...zeroOffset})} className="rounded border border-border px-2 py-1.5 text-xs">Restaurar posição</button>
              </fieldset>
            )}
            {rows.length > 0 && (
              <fieldset className="mb-3 flex flex-wrap items-end gap-2 rounded border border-border p-2 text-xs">
                <legend className="px-1 font-medium">Aplicar papel por camada</legend>
                <select aria-label="Camada DXF" value={layer} onChange={(e) => setLayer(e.target.value)}
                  className="rounded border border-border bg-card p-1.5">
                  <option value="">Escolher camada</option>
                  {[...new Set(rows.map((r) => r.candidate.layer))].map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
                <select aria-label="Papel da camada" value="" disabled={!layer} onChange={(e) => mapLayer(e.target.value)}
                  className="rounded border border-border bg-card p-1.5">
                  <option value="">Escolher papel</option><option value="ignore">Ignorar camada</option>
                  <option value="INNER_CUT">Recorte interno</option><option value="OUTER_CUT">Contorno externo</option>
                  <option value="HOLE">Furação (círculo até Ø35 mm)</option>
                </select>
              </fieldset>
            )}
            {positioned.filter((r) => r.include).length > 1 && (
              <fieldset className="mb-3 flex flex-wrap items-end gap-2 rounded border border-border p-2 text-xs">
                <legend className="px-1 font-medium">Transformar contornos marcados</legend>
                {([["x","X do grupo (mm)"],["y","Y do grupo (mm)"],["angle","Giro do grupo (°)"]] as const).map(([key,label]) =>
                  <label key={key} className="grid gap-1">{label}
                    <input className="w-28 rounded border border-border bg-card p-1.5" type="number" step="any"
                      value={group[key]} onChange={(e) => setGroup({...group,[key]:e.target.value})} />
                  </label>
                )}
                <button type="button" onClick={moveGroup} className="rounded border border-border px-2 py-1.5">Mover / girar grupo</button>
              </fieldset>
            )}
            <table className="w-full text-left text-xs">
              <thead><tr className="border-b border-border">
                <th className="p-1.5">Importar</th><th className="p-1.5">Camada</th><th className="p-1.5">Papel</th>
                <th className="p-1.5">Profundidade (mm)</th><th className="p-1.5">Situação</th>
              </tr></thead>
              <tbody>
                {positioned.map((r, i) => (
                  <tr key={r.candidate.id} className="border-b border-border/60 align-top">
                    <td className="p-1.5"><input type="checkbox" checked={r.include}
                      aria-label={`Importar contorno ${i + 1}`} onChange={(e) => patchRow(i, { include: e.target.checked })} /></td>
                    <td className="p-1.5">
                      <button type="button" aria-pressed={selectedIndex === i} onClick={() => setSelectedIndex(i)} className="text-left underline underline-offset-2">
                        {i + 1}. {r.candidate.layer}{r.candidate.circleDiameter ? ` · Ø${+r.candidate.circleDiameter.toFixed(2)}` : ""}
                      </button>
                    </td>
                    <td className="p-1.5">
                      <select className="rounded border border-border bg-card p-1" value={r.role} disabled={r.candidate.blocked}
                        onChange={(e) => patchRow(i, { role: e.target.value as DxfContourRole })}>
                        <option value="INNER_CUT">Recorte interno (INNER_CUT)</option>
                        <option value="OUTER_CUT">Contorno externo (OUTER_CUT)</option>
                        <option value="HOLE" disabled={!r.candidate.circleDiameter || r.candidate.circleDiameter > 35 + 1e-6}>Furação</option>
                      </select>
                    </td>
                    <td className="p-1.5">
                      {r.role === "OUTER_CUT" ? "—" : (
                        <input type="number" min={0} step={0.1} className="w-24 rounded border border-border bg-card p-1"
                          placeholder="NÃO INFORMADO" value={r.depth ?? ""}
                          onChange={(e) => patchRow(i, { depth: e.target.value === "" ? null : Number(e.target.value) })} />
                      )}
                    </td>
                    <td className="p-1.5 text-muted-foreground">
                      {r.candidate.blocked ? <span className="text-destructive">{r.candidate.issues.join(" ")}</span>
                        : r.role !== "OUTER_CUT" && dxfDepthIssue(piece,r.depth) ? <span className="text-destructive">{dxfDepthIssue(piece,r.depth)}</span>
                        : r.role !== "OUTER_CUT" && r.depth === null ? (r.candidate.depthSource === "ambiguous"
                          ? "Camada ambígua. Informe a profundidade." : "Profundidade não informada")
                        : r.role !== "OUTER_CUT" && r.candidate.depthSource === "layer" && r.depth === r.candidate.depth
                          ? "Passante pela convenção da camada" : "OK"}
                      {duplicates.has(r.candidate.id) && <p className="text-destructive">Duplicado na seleção.</p>}
                      {r.role !== "OUTER_CUT" && existingDxfContourIds(piece,r.candidate).length > 0 && (
                        <label className="mt-1 block">Já existe. <input type="checkbox" checked={r.replace}
                          onChange={(e) => patchRow(i, {replace:e.target.checked, ...(e.target.checked ? {include:true} : {})})} /> Substituir
                        </label>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {warnings.length > 0 && <ul className="mt-2 text-xs text-warning">{warnings.map((m, i) => <li key={i}>{m}</li>)}</ul>}
            {error && <p className="mt-2 text-xs text-destructive">{error}</p>}
            <div className="mt-3 flex justify-end gap-2">
              <button onClick={close} className="rounded border border-border px-3 py-1.5 text-xs">Cancelar</button>
              <button onClick={apply} disabled={!canApply}
                className="rounded border border-accent bg-accent/15 px-3 py-1.5 text-xs font-medium text-accent disabled:opacity-50">Aplicar</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
