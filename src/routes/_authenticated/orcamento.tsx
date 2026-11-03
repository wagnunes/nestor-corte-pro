import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/cnc/AppShell";
import { round } from "@/lib/cnc/geometry";
import { useCnc } from "@/lib/cnc/store";

import {
  brl,
  buildQuote,
  DEFAULT_RATES,
  quoteHtml,
  RATES_STORAGE_KEY,
  type PricingRates,
} from "@/lib/cnc/pricing";
import { summarizeSheets, summarizeTapes } from "@/lib/cnc/materials-summary";
import { materialsListHtml } from "@/lib/cnc/materials-print";

export const Route = createFileRoute("/_authenticated/orcamento")({
  head: () => ({
    meta: [
      { title: "Orçamento de produção — CNC NEST PRO" },
      {
        name: "description",
        content:
          "Precificação da produção MDF: metro linear de corte, fita de borda, furos, rasgos e chapas consumidas com margem configurável.",
      },
      { property: "og:title", content: "Orçamento de produção — CNC NEST PRO" },
      {
        property: "og:description",
        content: "Custos de corte, fita, furos e rasgos calculados a partir das peças importadas.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: OrcamentoPage,
});

const FIELDS: { key: keyof PricingRates; label: string; unit: string; step: number }[] = [
  { key: "cutPerMeter", label: "Corte", unit: "R$ / metro linear", step: 0.5 },
  { key: "bandingPerMeter", label: "Fita de borda", unit: "R$ / metro linear", step: 0.5 },
  { key: "perHoleSmall", label: "Furo até 35 mm", unit: "R$ / unidade", step: 0.05 },
  { key: "perHoleLarge", label: "Furo acima de 35 mm", unit: "R$ / unidade", step: 0.05 },
  { key: "groovePerMeter", label: "Rasgo / canal", unit: "R$ / metro linear", step: 0.5 },
];

function OrcamentoPage() {
  const { pieces, project, nesting } = useCnc();
  const [rates, setRates] = useState<PricingRates>(DEFAULT_RATES);
  const [tab, setTab] = useState<"precos" | "materiais">("precos");

  useEffect(() => {
    try {
      const raw = localStorage.getItem(RATES_STORAGE_KEY);
      if (raw) setRates({ ...DEFAULT_RATES, ...(JSON.parse(raw) as PricingRates) });
    } catch {
      /* config corrompida: mantém padrão */
    }
  }, []);

  const setRate = (key: keyof PricingRates, value: number) => {
    setRates((r) => {
      const next = { ...r, [key]: Number.isFinite(value) ? value : 0 };
      try {
        localStorage.setItem(RATES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignora quota */
      }
      return next;
    });
  };

  const quote = useMemo(() => buildQuote(pieces, rates), [pieces, rates]);
  const sheets = useMemo(() => summarizeSheets(nesting, pieces), [nesting, pieces]);
  const tapes = useMemo(() => summarizeTapes(pieces), [pieces]);
  const t = quote.totals;

  const exportPdf = (mode: "simple" | "full") => {
    if (!quote.rows.length) {
      toast.error("Nenhuma peça com dimensão válida para orçar.");
      return;
    }
    const html = quoteHtml(quote, {
      projectName: project.name,
      client: project.client,
      projectRef: project.projectRef,
      mode,
    });
    const w = window.open("", "_blank", "width=900,height=1000");
    if (!w) {
      toast.error("Bloqueado pelo navegador: permita pop-ups para gerar o PDF.");
      return;
    }
    w.document.open();
    w.document.write(html);
    w.document.close();
    toast.success(
      mode === "simple"
        ? "PDF simplificado: use 'Salvar como PDF'."
        : "PDF completo: use 'Salvar como PDF'.",
    );
  };


  const printMaterialsPdf = () => {
    if (!sheets.groups.length && !tapes.groups.length) {
      toast.error("Nenhum material disponível para imprimir.");
      return;
    }
    const html = materialsListHtml(sheets, tapes, {
      projectName: project.name,
      client: project.client,
      projectRef: project.projectRef,
    });
    const w = window.open("", "_blank", "width=900,height=1000");
    if (!w) {
      toast.error("Bloqueado pelo navegador: permita pop-ups para gerar o PDF.");
      return;
    }
    w.document.open();
    w.document.write(html);
    w.document.close();
    toast.success("Lista de materiais: na impressão, escolha 'Salvar como PDF'.");
  };

  return (
    <div className="budget-page">
      <PageHeader
        title="Orçamento"
        description="Precificação por medida real: corte pelo perímetro da peça, fita pelas bordas marcadas, furos por unidade e rasgos pelo comprimento usinado."
        actions={tab === "materiais" ? (
          <button
            type="button"
            disabled={!sheets.groups.length && !tapes.groups.length}
            className="rounded bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            onClick={printMaterialsPdf}
          >
            Imprimir lista de materiais (PDF)
          </button>
        ) : (
          <div className="flex gap-2">
            <button
              className="rounded border border-border bg-card px-3 py-1.5 text-sm hover:bg-secondary"
              onClick={() => exportPdf("simple")}
            >
              PDF simplificado
            </button>
            <button
              className="rounded bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:opacity-90"
              onClick={() => exportPdf("full")}
            >
              PDF completo
            </button>
          </div>
        )}

      />

      <div className="mb-5 flex gap-2">
        {(
          [
            ["precos", "Preços"],
            ["materiais", "Materiais"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`rounded px-4 py-1.5 text-sm font-medium ${
              tab === key
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-card hover:bg-secondary"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "materiais" ? (
        <MateriaisView sheets={sheets} tapes={tapes} />
      ) : (
      <>
      <section className="panel mb-5 p-4">
        <p className="tech-label mb-3">Tabela de preços</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {FIELDS.map((f) => (
            <label key={f.key} className="block">
              <span className="text-sm font-medium">{f.label}</span>
              <input
                type="number"
                min={0}
                step={f.step}
                value={rates[f.key]}
                onChange={(e) => setRate(f.key, Number(e.target.value))}
                className="num mt-1 w-full rounded border border-border bg-background px-2 py-1.5 text-sm"
              />
              <span className="tech-label">{f.unit}</span>
            </label>
          ))}
        </div>
      </section>

      <section className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Corte" detail={`${round(t.cutMeters, 2)} ml`} value={brl(t.cutCost)} />
        <Kpi label="Fita de borda" detail={`${round(t.bandingMeters, 2)} ml`} value={brl(t.bandingCost)} />
        <Kpi
          label="Furos"
          detail={`${t.holesSmall + t.holesLarge} un (${t.holesSmall} até 35mm · ${t.holesLarge} maiores)`}
          value={brl(t.holesCost)}
        />
        <Kpi label="Rasgos" detail={`${round(t.grooveMeters, 2)} ml`} value={brl(t.grooveCost)} />
        <Kpi label="Total" detail={`${quote.rows.length} peças orçadas`} value={brl(t.total)} highlight />
      </section>

      {!!quote.skipped.length && (
        <p className="mb-4 rounded border border-error/40 bg-error/10 p-3 text-sm text-error">
          {quote.skipped.length} peça(s) fora do orçamento:{" "}
          {quote.skipped.map((s) => `${s.code} (${s.reason})`).join(", ")}
        </p>
      )}

      {!quote.rows.length ? (
        <p className="panel p-4 text-sm text-muted-foreground">
          Importe peças (CSV / JSON / PDF) para gerar o orçamento.
        </p>
      ) : (
        <div className="panel overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-secondary">
                {[
                  "Código",
                  "Peça",
                  "Qtd",
                  "Esp.",
                  "Corte (ml)",
                  "Fita (ml)",
                  "Furos",
                  "Rasgos (ml)",
                  "Corte",
                  "Fita",
                  "Furos",
                  "Rasgos",
                  "Total",
                ].map((h, i) => (
                  <th key={`${h}-${i}`} className="tech-label border-b border-border p-2 text-left">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="num">
              {quote.rows.map((r) => (
                <tr key={r.id} className="odd:bg-card">
                  <td className="border-b border-border p-2 font-medium">{r.code}</td>
                  <td className="border-b border-border p-2">{r.name}</td>
                  <td className="border-b border-border p-2">{r.quantity}</td>
                  <td className="border-b border-border p-2">{r.thickness ?? "—"}</td>
                  <td className="border-b border-border p-2">{round(r.cutMeters, 2)}</td>
                  <td className="border-b border-border p-2">{round(r.bandingMeters, 2)}</td>
                  <td className="border-b border-border p-2">
                    {r.holesSmall + r.holesLarge}
                    {r.holesLarge > 0 && (
                      <span className="ml-1 text-xs text-muted-foreground">({r.holesLarge} &gt;35)</span>
                    )}
                  </td>
                  <td className="border-b border-border p-2">{round(r.grooveMeters, 2)}</td>
                  <td className="border-b border-border p-2">{brl(r.cutCost)}</td>
                  <td className="border-b border-border p-2">{brl(r.bandingCost)}</td>
                  <td className="border-b border-border p-2">{brl(r.holesCost)}</td>
                  <td className="border-b border-border p-2">{brl(r.grooveCost)}</td>
                  <td className="border-b border-border p-2 font-semibold">{brl(r.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </>
      )}
    </div>
  );
}

const m2 = (v: number) =>
  v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function MateriaisView({
  sheets,
  tapes,
}: {
  sheets: ReturnType<typeof summarizeSheets>;
  tapes: ReturnType<typeof summarizeTapes>;
}) {
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <section className="panel overflow-x-auto">
        <p className="tech-label p-3 pb-0">Chapas por material e espessura</p>
        {sheets.estimated && (
          <p className="mx-3 mt-2 rounded border border-warning/40 bg-warning/10 p-2 text-sm text-warning">
            Nesting não gerado: valores estimados pela área das peças. Gere o nesting para ver a
            quantidade de chapas.
          </p>
        )}
        {!sheets.groups.length ? (
          <p className="p-3 text-sm text-muted-foreground">Importe peças para ver as chapas.</p>
        ) : (
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-secondary">
                {(sheets.estimated
                  ? ["Material", "Esp. (mm)", "Área das peças (m²)"]
                  : ["Material", "Esp. (mm)", "Chapas", "Área/chapa (m²)", "Área total (m²)"]
                ).map((h) => (
                  <th key={h} className="tech-label border-b border-border p-2 text-left">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="num">
              {sheets.groups.map((g) => (
                <tr key={`${g.material}-${g.thickness}`} className="odd:bg-card">
                  <td className="border-b border-border p-2 font-medium">{g.material}</td>
                  <td className="border-b border-border p-2">{g.thickness ?? "—"}</td>
                  {!sheets.estimated && (
                    <td className="border-b border-border p-2">{g.sheetCount}</td>
                  )}
                  {!sheets.estimated && (
                    <td className="border-b border-border p-2">
                      {g.areaPerSheetM2 !== null ? m2(g.areaPerSheetM2) : "—"}
                    </td>
                  )}
                  <td className="border-b border-border p-2">{m2(g.totalAreaM2)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-secondary font-semibold">
                <td className="p-2">Total</td>
                <td className="p-2" />
                {!sheets.estimated && <td className="num p-2">{sheets.totalSheets}</td>}
                {!sheets.estimated && <td className="p-2" />}
                <td className="num p-2">{m2(sheets.totalAreaM2)}</td>
              </tr>
            </tfoot>
          </table>
        )}
      </section>

      <section className="panel overflow-x-auto">
        <p className="tech-label p-3 pb-0">Fitas de borda por material e espessura</p>
        {!tapes.groups.length ? (
          <p className="p-3 text-sm text-muted-foreground">
            Nenhuma fita de borda marcada nas peças.
          </p>
        ) : (
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-secondary">
                {["Fita", "Material da peça", "Esp. (mm)", "Metragem (ml)"].map((h) => (
                  <th key={h} className="tech-label border-b border-border p-2 text-left">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="num">
              {tapes.groups.map((g) => (
                <tr key={`${g.tape}-${g.material}-${g.thickness}`} className="odd:bg-card">
                  <td className="border-b border-border p-2 font-medium">{g.tape}</td>
                  <td className="border-b border-border p-2">{g.material}</td>
                  <td className="border-b border-border p-2">{g.thickness ?? "—"}</td>
                  <td className="border-b border-border p-2">{m2(g.meters)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-secondary font-semibold">
                <td className="p-2" colSpan={3}>
                  Total
                </td>
                <td className="num p-2">{m2(tapes.totalMeters)}</td>
              </tr>
            </tfoot>
          </table>
        )}
      </section>
    </div>
  );
}

function Kpi({
  label,
  value,
  detail,
  highlight,
}: {
  label: string;
  value: string;
  detail: string;
  highlight?: boolean;
}) {
  return (
    <div className={`panel p-3 ${highlight ? "border-primary/50 bg-primary/5" : ""}`}>
      <p className="tech-label">{label}</p>
      <p className="num text-lg font-semibold">{value}</p>
      <p className="tech-label truncate">{detail}</p>
    </div>
  );
}
