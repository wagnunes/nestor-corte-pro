import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components/cnc/AppShell";
import { StatusTag } from "./pecas";
import { fmt } from "@/lib/cnc/geometry";
import { useCnc } from "@/lib/cnc/store";
import { OPERATION_TYPES } from "@/lib/cnc/types";

export const Route = createFileRoute("/_authenticated/operacoes")({
  head: () => ({
    meta: [
      { title: "Operações CNC — CNC NEST PRO" },
      {
        name: "description",
        content:
          "Tabela de operações CNC com filtros por peça, tipo, face, diâmetro e profundidade, e validação de compatibilidade de ferramenta.",
      },
      { property: "og:title", content: "Operações CNC — CNC NEST PRO" },
      { property: "og:description", content: "Furos, rasgos, canais, pockets, recortes e marcações com validação." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: OperacoesPage,
});

function OperacoesPage() {
  const { pieces, validation, tools, setTools } = useCnc();
  const [fPiece, setFPiece] = useState("");
  const [fType, setFType] = useState("");
  const [fFace, setFFace] = useState("");
  const [fDia, setFDia] = useState("");

  const rows = useMemo(
    () =>
      pieces.flatMap((p) =>
        p.operations
          .filter((o) => !fPiece || p.code.toLowerCase().includes(fPiece.toLowerCase()))
          .filter((o) => !fType || o.type === fType)
          .filter((o) => !fFace || o.face === fFace)
          .filter((o) => !fDia || (o.diameter !== null && Math.abs(o.diameter - Number(fDia)) < 1e-6))
          .map((o) => ({ piece: p, op: o })),
      ),
    [pieces, fPiece, fType, fFace, fDia],
  );

  return (
    <div className="operations-page">
      <PageHeader
        title="Operações CNC"
        description="Nenhuma operação é convertida automaticamente em outra. Incompatibilidades são apenas sinalizadas."
      />

      <div className="panel mb-4 flex flex-wrap gap-2 p-3">
        <input
          placeholder="Peça"
          value={fPiece}
          onChange={(e) => setFPiece(e.target.value)}
          className="w-32 rounded border border-input bg-card px-2 py-1 text-sm"
        />
        <select value={fType} onChange={(e) => setFType(e.target.value)} className="rounded border border-input bg-card px-2 py-1 text-sm">
          <option value="">Todos os tipos</option>
          {OPERATION_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <select value={fFace} onChange={(e) => setFFace(e.target.value)} className="rounded border border-input bg-card px-2 py-1 text-sm">
          <option value="">Todas as faces</option>
          {["TOP", "BOTTOM", "unknown"].map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>
        <input
          placeholder="Ø exato"
          value={fDia}
          onChange={(e) => setFDia(e.target.value)}
          className="num w-24 rounded border border-input bg-card px-2 py-1 text-sm"
        />
        <span className="num ml-auto self-center text-xs text-muted-foreground">{rows.length} operações</span>
      </div>

      <div className="panel overflow-x-auto">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="bg-secondary">
              {["Peça", "Tipo", "X", "Y", "Ø", "Largura", "Comprimento", "Profundidade", "Face", "Ferramenta", "Validação"].map((h) => (
                <th key={h} className="tech-label border-b border-border p-2 text-left">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="num">
            {rows.slice(0, 600).map(({ piece, op }) => {
              const issue = validation.issues.find((i) => i.operationId === op.id);
              return (
                <tr key={op.id} className="odd:bg-card">
                  <td className="border-b border-border p-2">{piece.code}</td>
                  <td className="border-b border-border p-2">{op.type}</td>
                  <td className="border-b border-border p-2">{fmt(op.x)}</td>
                  <td className="border-b border-border p-2">{fmt(op.y)}</td>
                  <td className="border-b border-border p-2">{fmt(op.diameter)}</td>
                  <td className="border-b border-border p-2">{fmt(op.width)}</td>
                  <td className="border-b border-border p-2">{fmt(op.height)}</td>
                  <td className="border-b border-border p-2">{fmt(op.depth)}</td>
                  <td className="border-b border-border p-2">{op.face}</td>
                  <td className="border-b border-border p-2">{op.tool ?? "NÃO INFORMADO"}</td>
                  <td className="border-b border-border p-2">
                    {issue ? <span title={issue.message}><StatusTag status={issue.severity} /></span> : <StatusTag status="VALID" />}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <p className="p-4 text-sm text-muted-foreground">Nenhuma operação encontrada.</p>}
      </div>

      <section className="panel mt-4 p-4">
        <h2 className="tech-label mb-3">Biblioteca de ferramentas</h2>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-secondary">
                {["Ferramenta", "Ø (mm)", "Tipo", "Comprimento", "Raio", "Aplicação"].map((h) => (
                  <th key={h} className="tech-label border-b border-border p-2 text-left">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="num">
              {tools.map((t, i) => (
                <tr key={t.id} className="odd:bg-card">
                  <td className="border-b border-border p-2">{t.name}</td>
                  <td className="border-b border-border p-2">
                    <input
                      type="number"
                      step="0.1"
                      value={t.diameter}
                      onChange={(e) => {
                        const next = [...tools];
                        const d = Number(e.target.value);
                        next[i] = { ...t, diameter: d, radius: d / 2 };
                        setTools(next);
                      }}
                      className="num w-20 rounded border border-input bg-background px-1 py-0.5"
                    />
                  </td>
                  <td className="border-b border-border p-2">{t.type}</td>
                  <td className="border-b border-border p-2">{t.length}</td>
                  <td className="border-b border-border p-2">{t.radius}</td>
                  <td className="border-b border-border p-2">{t.application}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
