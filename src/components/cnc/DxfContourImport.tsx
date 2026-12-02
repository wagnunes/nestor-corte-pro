import { useRef, useState, type PointerEvent } from "react";
import { toast } from "sonner";
import type { Piece } from "@/lib/cnc/types";
import {
  applyDxfContours, dxfContourBounds, parseDxfContoursForPiece, positionDxfContour,
  type DxfContourCandidate, type DxfContourRole,
} from "@/lib/cnc/dxf-piece-contours";

type Row = {
  candidate: DxfContourCandidate;
  include: boolean;
  role: DxfContourRole;
  depth: number | null;
  offsetX: string;
  offsetY: string;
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
  const drag = useRef<Drag | null>(null);
  const positioned = rows.map((row) => ({
    ...row,
    candidate: positionDxfContour(row.candidate, piece, { x: Number(row.offsetX), y: Number(row.offsetY) }),
  }));
  const canApply = positioned.some((row) => row.include) &&
    !positioned.some((row) => row.include && row.candidate.blocked);

  const load = async (f: File) => {
    try {
      const r = parseDxfContoursForPiece(await f.text(), piece);
      setFile(f.name);
      setWarnings(r.warnings);
      setError(r.candidates.length ? null : "Nenhum contorno fechado encontrado no DXF.");
      setSelectedIndex(0);
      setRows(r.candidates.map((c) => ({
        candidate: c, include: !c.blocked, role: c.suggestedRole, depth: c.depth, ...zeroOffset,
      })));
    } catch (e) {
      setError(`${f.name}: ${(e as Error).message}`);
    }
  };
  const close = () => {
    drag.current = null;
    setFixedViewBox(null);
    setFile(null); setRows([]); setWarnings([]); setError(null);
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
      const patch = applyDxfContours(piece, sel.map((r) => ({ candidate: r.candidate, role: r.role, depth: r.depth })), file ?? "DXF");
      onApply(patch);
      const missing = sel.filter((r) => r.role === "INNER_CUT" && r.depth === null).length;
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
            <p className="mb-3 text-xs text-muted-foreground">Arraste um contorno na prévia ou ajuste o deslocamento em X e Y. A origem da peça fica no canto inferior esquerdo.</p>
            {rows.length > 0 && (
              <svg viewBox={viewBox} aria-label="Prévia dos contornos na peça"
                onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}
                className="mb-3 h-64 w-full touch-none rounded border border-border bg-card">
                <g transform={`translate(0 ${h}) scale(1 -1)`}>
                  <rect x={0} y={0} width={w} height={h} fill="none" stroke="currentColor" strokeOpacity={0.5} strokeWidth={Math.max(w, h) / 400} />
                  {piece.contour?.length ? <polygon points={piece.contour.map((p) => `${p.x},${p.y}`).join(" ")}
                    fill="none" stroke="currentColor" strokeOpacity={0.65} vectorEffect="non-scaling-stroke" /> : null}
                  {positioned.map((r, i) => ({ r, i })).sort((a, b) => b.r.candidate.area - a.r.candidate.area).map(({ r, i }) => (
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
                <label className="grid gap-1 text-xs">Deslocamento X (mm)
                  <input type="number" step="any" value={selected.offsetX} onChange={(e) => patchRow(selectedIndex, { offsetX: e.target.value })}
                    className="w-28 rounded border border-border bg-card p-1.5" />
                </label>
                <label className="grid gap-1 text-xs">Deslocamento Y (mm)
                  <input type="number" step="any" value={selected.offsetY} onChange={(e) => patchRow(selectedIndex, { offsetY: e.target.value })}
                    className="w-28 rounded border border-border bg-card p-1.5" />
                </label>
                <button type="button" onClick={centerSelected} className="rounded border border-border px-2 py-1.5 text-xs">Centralizar na peça</button>
                <button type="button" onClick={() => patchRow(selectedIndex, zeroOffset)} className="rounded border border-border px-2 py-1.5 text-xs">Restaurar posição</button>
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
                        : r.role === "INNER_CUT" && r.depth === null ? "Profundidade NÃO INFORMADA" : "OK"}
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
