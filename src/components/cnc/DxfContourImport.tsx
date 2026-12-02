import { useState } from "react";
import { toast } from "sonner";
import type { Piece } from "@/lib/cnc/types";
import {
  applyDxfContours, parseDxfContoursForPiece,
  type DxfContourCandidate, type DxfContourRole,
} from "@/lib/cnc/dxf-piece-contours";

type Row = { candidate: DxfContourCandidate; include: boolean; role: DxfContourRole; depth: number | null };

/** Importa contornos de um DXF para a peça aberta, com prévia e confirmação. */
export function DxfContourImport({ piece, onApply }: {
  piece: Piece;
  onApply: (patch: Pick<Piece, "operations" | "contour">) => void;
}) {
  const [file, setFile] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = async (f: File) => {
    try {
      const r = parseDxfContoursForPiece(await f.text(), piece);
      setFile(f.name);
      setWarnings(r.warnings);
      setError(r.candidates.length ? null : "Nenhum contorno fechado encontrado no DXF.");
      setRows(r.candidates.map((c) => ({ candidate: c, include: !c.blocked, role: c.suggestedRole, depth: c.depth })));
    } catch (e) {
      setError(`${f.name}: ${(e as Error).message}`);
    }
  };
  const close = () => { setFile(null); setRows([]); setWarnings([]); setError(null); };
  const patchRow = (i: number, p: Partial<Row>) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...p } : r)));

  const apply = () => {
    try {
      const sel = rows.filter((r) => r.include);
      if (!sel.length) return setError("Selecione ao menos um contorno.");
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
            <p className="mb-3 text-xs text-muted-foreground">Coordenadas lidas em mm reais, com origem no canto inferior esquerdo da peça. Nada é escalado nem deslocado.</p>
            {rows.length > 0 && (
              <svg viewBox={`${-pad} ${-pad} ${w + 2 * pad} ${h + 2 * pad}`} className="mb-3 h-64 w-full rounded border border-border bg-card">
                <g transform={`translate(0 ${h}) scale(1 -1)`}>
                  <rect x={0} y={0} width={w} height={h} fill="none" stroke="currentColor" strokeOpacity={0.5} strokeWidth={Math.max(w, h) / 400} />
                  {rows.map((r, i) => (
                    <polygon key={i} points={r.candidate.points.map((p) => `${p.x},${p.y}`).join(" ")}
                      fill={r.candidate.blocked ? "rgba(239,68,68,.15)" : r.include ? (r.role === "OUTER_CUT" ? "rgba(124,199,255,.12)" : "rgba(243,201,122,.25)") : "none"}
                      stroke={r.candidate.blocked ? "#ef4444" : r.role === "OUTER_CUT" ? "#7CC7FF" : "#F3C97A"}
                      strokeDasharray={r.include ? undefined : "4 4"} strokeWidth={Math.max(w, h) / 250} />
                  ))}
                </g>
              </svg>
            )}
            <table className="w-full text-left text-xs">
              <thead><tr className="border-b border-border">
                <th className="p-1.5">Importar</th><th className="p-1.5">Camada</th><th className="p-1.5">Papel</th>
                <th className="p-1.5">Profundidade (mm)</th><th className="p-1.5">Situação</th>
              </tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.candidate.id} className="border-b border-border/60 align-top">
                    <td className="p-1.5"><input type="checkbox" checked={r.include} disabled={r.candidate.blocked}
                      aria-label={`Importar contorno ${i + 1}`} onChange={(e) => patchRow(i, { include: e.target.checked })} /></td>
                    <td className="p-1.5">{r.candidate.layer}{r.candidate.circleDiameter ? ` · Ø${+r.candidate.circleDiameter.toFixed(2)}` : ""}</td>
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
              <button onClick={apply} disabled={!rows.some((r) => r.include)}
                className="rounded border border-accent bg-accent/15 px-3 py-1.5 text-xs font-medium text-accent disabled:opacity-50">Aplicar</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
