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


  return (
    <div>
      <PageHeader
        title="Orçamento"
        description="Precificação por medida real: corte pelo perímetro da peça, fita pelas bordas marcadas, furos por unidade e rasgos pelo comprimento usinado."
        actions={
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
        }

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
