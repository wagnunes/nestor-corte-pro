import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import { PageHeader } from "@/components/cnc/AppShell";
import { round } from "@/lib/cnc/geometry";
import { useCnc } from "@/lib/cnc/store";
import { generateSheetDxf } from "@/lib/cnc/dxf";
import { downloadBlob } from "@/lib/cnc/exporters";
import { sheetFileBase, sheetName } from "@/lib/cnc/sheet-naming";

export const Route = createFileRoute("/_authenticated/chapas")({
  head: () => ({
    meta: [
      { title: "Chapas e aproveitamento — CNC NEST PRO" },
      {
        name: "description",
        content:
          "Controle de chapas de MDF: dimensões, peças por chapa, área ocupada, área desperdiçada e percentual de aproveitamento.",
      },
      { property: "og:title", content: "Chapas e aproveitamento — CNC NEST PRO" },
      { property: "og:description", content: "Aproveitamento e desperdício por chapa do plano de corte." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ChapasPage,
});

function ChapasPage() {
  const { nesting, nestingStale, pieces, project, validation, exportUnlocked } = useCnc();
  const blocked = validation.counts.CRITICAL > 0 && !exportUnlocked;

  return (
    <div>
      <PageHeader
        title="Chapas"
        description="Aproveitamento = área das peças ÷ área útil da chapa × 100."
      />
      {!nesting ? (
        <p className="panel p-4 text-sm text-muted-foreground">Execute o nesting para visualizar as chapas.</p>
      ) : (
        <div className="panel overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-secondary">
                {["Chapa", "Dimensão", "Espessura", "Material", "Peças", "Área chapa", "Área útil", "Área ocupada", "Desperdício", "Aproveitamento", "Status", "DXF"].map(
                  (h) => (
                    <th key={h} className="tech-label border-b border-border p-2 text-left">
                      {h}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody className="num">
              {nesting.sheets.map((s) => {
                const sheetArea = (s.width * s.height) / 1e6;
                const usable = s.usableArea / 1e6;
                const used = s.usedArea / 1e6;
                return (
                  <tr key={s.index} className="odd:bg-card">
                    <td className="border-b border-border p-2 font-medium">{sheetName(s)}</td>
                    <td className="border-b border-border p-2">
                      {s.width} × {s.height}
                    </td>
                    <td className="border-b border-border p-2">
                      {s.thickness !== null ? `${s.thickness} mm` : "NÃO INFORMADO"}
                    </td>
                    <td className="border-b border-border p-2">{s.material ?? "NÃO INFORMADO"}</td>
                    <td className="border-b border-border p-2">{s.items.length}</td>
                    <td className="border-b border-border p-2">{round(sheetArea, 3)} m²</td>
                    <td className="border-b border-border p-2">{round(usable, 3)} m²</td>
                    <td className="border-b border-border p-2">{round(used, 3)} m²</td>
                    <td className="border-b border-border p-2">{round(100 - s.utilization, 2)}%</td>
                    <td className="border-b border-border p-2 text-success">{round(s.utilization, 2)}%</td>
                    <td className="border-b border-border p-2">{s.items.length ? "OK" : "VAZIA"}</td>
                    <td className="border-b border-border p-2">
                      <button
                        onClick={() => {
                          if (nestingStale) { toast.error("Plano desatualizado. Reprocesse o Nesting antes de exportar."); return; }
                          if (blocked) {
                            toast.error("EXPORTAÇÃO BLOQUEADA — existem erros críticos.");
                            return;
                          }
                          downloadBlob(
                            generateSheetDxf(s, pieces, project.settings),
                            `${sheetFileBase(s)}.dxf`,
                            "application/dxf",
                          );
                        }}
                        className="rounded border border-border px-2 py-0.5 text-xs hover:bg-secondary"
                      >
                        Baixar
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
