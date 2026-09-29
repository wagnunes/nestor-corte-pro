/**
 * Orçamento de produção: precificação de corte, fita de borda, furos e rasgos.
 * Todas as medidas de entrada em milímetros; conversões explícitas para m / ml.
 */
import type { Piece } from "./types";

export interface PricingRates {
  /** R$ por metro linear de corte (contorno da peça) */
  cutPerMeter: number;
  /** R$ por metro linear de fita de borda aplicada */
  bandingPerMeter: number;
  /** R$ por furo com diâmetro até 35 mm */
  perHoleSmall: number;
  /** R$ por furo com diâmetro acima de 35 mm */
  perHoleLarge: number;
  /** R$ por metro linear de rasgo/canal usinado */
  groovePerMeter: number;
}

/** Diâmetro limite entre furo pequeno e grande (mm) */
export const HOLE_DIAMETER_LIMIT = 35;

export const DEFAULT_RATES: PricingRates = {
  cutPerMeter: 3.5,
  bandingPerMeter: 3,
  perHoleSmall: 2.5,
  perHoleLarge: 5,
  groovePerMeter: 2.5,
};

export const RATES_STORAGE_KEY = "cnc-nest-pro:pricing:v1";

const HOLE_TYPES = new Set([
  "HOLE",
  "THROUGH_HOLE",
  "BLIND_HOLE",
  "DRILLING",
  "HINGE",
  "HINGE",
  "MINIFIX",
  "DOWEL",
]);

const GROOVE_TYPES = new Set(["SLOT", "CHANNEL", "POCKET", "RECESS"]);

export interface PieceQuote {
  id: string;
  code: string;
  name: string;
  quantity: number;
  material: string;
  thickness: number | null;
  /** metros lineares de corte (total, já multiplicado pela quantidade) */
  cutMeters: number;
  bandingMeters: number;
  /** furos até 35 mm (total, já multiplicado pela quantidade) */
  holesSmall: number;
  /** furos acima de 35 mm (total, já multiplicado pela quantidade) */
  holesLarge: number;
  grooveMeters: number;
  cutCost: number;
  bandingCost: number;
  holesCost: number;
  grooveCost: number;
  total: number;
}

export interface Quote {
  rows: PieceQuote[];
  totals: {
    cutMeters: number;
    bandingMeters: number;
    holesSmall: number;
    holesLarge: number;
    grooveMeters: number;
    cutCost: number;
    bandingCost: number;
    holesCost: number;
    grooveCost: number;
    total: number;
  };
  /** peças sem dimensão: não entram no cálculo */
  skipped: { code: string; reason: string }[];
}

function grooveLength(w: number | null, h: number | null): number {
  const a = w ?? 0;
  const b = h ?? 0;
  return Math.max(a, b);
}

/** diâmetro do furo em mm; null quando NÃO INFORMADO */
function holeDiameter(op: Piece["operations"][number]): number | null {
  // importadores (CSV/JSON/PDF) gravam o diâmetro em op.diameter;
  // width/height servem apenas como fallback para operações manuais
  if (op.diameter !== null && op.diameter > 0) return op.diameter;
  if (op.width === null && op.height === null) return null;
  const d = Math.max(op.width ?? 0, op.height ?? 0);
  return d > 0 ? d : null;
}

export function buildQuote(pieces: Piece[], rates: PricingRates): Quote {
  const rows: PieceQuote[] = [];
  const skipped: { code: string; reason: string }[] = [];

  for (const p of pieces) {
    const qty = Number.isFinite(p.quantity) && p.quantity > 0 ? p.quantity : 0;
    if (p.width === null || p.height === null || qty === 0) {
      skipped.push({
        code: p.code,
        reason: p.width === null || p.height === null ? "dimensão NÃO INFORMADA" : "quantidade inválida",
      });
      continue;
    }

    const perimeterMm = 2 * (p.width + p.height);
    const cutMeters = (perimeterMm * qty) / 1000;

    let bandingMm = 0;
    if (p.edgeBanding.top) bandingMm += p.width;
    if (p.edgeBanding.bottom) bandingMm += p.width;
    if (p.edgeBanding.left) bandingMm += p.height;
    if (p.edgeBanding.right) bandingMm += p.height;
    const bandingMeters = (bandingMm * qty) / 1000;

    let holesSmallPerPiece = 0;
    let holesLargePerPiece = 0;
    let grooveMmPerPiece = 0;
    for (const op of p.operations) {
      if (HOLE_TYPES.has(op.type)) {
        const d = holeDiameter(op);
        // diâmetro NÃO INFORMADO: tarifa como furo pequeno (regra conservadora)
        if (d !== null && d > HOLE_DIAMETER_LIMIT) holesLargePerPiece += 1;
        else holesSmallPerPiece += 1;
      } else if (GROOVE_TYPES.has(op.type)) {
        grooveMmPerPiece += grooveLength(op.width, op.height);
      }
    }
    const holesSmall = holesSmallPerPiece * qty;
    const holesLarge = holesLargePerPiece * qty;
    const grooveMeters = (grooveMmPerPiece * qty) / 1000;

    const cutCost = cutMeters * rates.cutPerMeter;
    const bandingCost = bandingMeters * rates.bandingPerMeter;
    const holesCost = holesSmall * rates.perHoleSmall + holesLarge * rates.perHoleLarge;
    const grooveCost = grooveMeters * rates.groovePerMeter;

    rows.push({
      id: p.id,
      code: p.code,
      name: p.name,
      quantity: qty,
      material: p.material,
      thickness: p.thickness,
      cutMeters,
      bandingMeters,
      holesSmall,
      holesLarge,
      grooveMeters,
      cutCost,
      bandingCost,
      holesCost,
      grooveCost,
      total: cutCost + bandingCost + holesCost + grooveCost,
    });
  }

  const sum = (fn: (r: PieceQuote) => number) => rows.reduce((acc, r) => acc + fn(r), 0);

  return {
    rows,
    skipped,
    totals: {
      cutMeters: sum((r) => r.cutMeters),
      bandingMeters: sum((r) => r.bandingMeters),
      holesSmall: sum((r) => r.holesSmall),
      holesLarge: sum((r) => r.holesLarge),
      grooveMeters: sum((r) => r.grooveMeters),
      cutCost: sum((r) => r.cutCost),
      bandingCost: sum((r) => r.bandingCost),
      holesCost: sum((r) => r.holesCost),
      grooveCost: sum((r) => r.grooveCost),
      total: sum((r) => r.total),
    },
  };
}

export function brl(v: number): string {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function quoteCsv(quote: Quote, projectName: string): string {
  const head = [
    "Codigo",
    "Nome",
    "Qtd",
    "Material",
    "Espessura",
    "Corte_ml",
    "Fita_ml",
    "Furos_ate35",
    "Furos_maiores35",
    "Rasgos_ml",
    "Custo_corte",
    "Custo_fita",
    "Custo_furos",
    "Custo_rasgos",
    "Total",
  ].join(";");
  const body = quote.rows.map((r) =>
    [
      r.code,
      r.name,
      r.quantity,
      r.material,
      r.thickness ?? "NÃO INFORMADO",
      r.cutMeters.toFixed(3),
      r.bandingMeters.toFixed(3),
      r.holesSmall,
      r.holesLarge,
      r.grooveMeters.toFixed(3),
      r.cutCost.toFixed(2),
      r.bandingCost.toFixed(2),
      r.holesCost.toFixed(2),
      r.grooveCost.toFixed(2),
      r.total.toFixed(2),
    ].join(";"),
  );
  const t = quote.totals;
  const footer = [`# Projeto;${projectName}`, `# Total;${t.total.toFixed(2)}`];
  return [head, ...body, "", ...footer].join("\n");
}

const esc = (s: string | number | null | undefined) =>
  String(s ?? "—").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c] as string);

const n2 = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Documento de orçamento pronto para impressão / salvar em PDF (A4 retrato). */
export function quoteHtml(
  quote: Quote,
  info: { projectName: string; client?: string; projectRef?: string; mode?: "simple" | "full" },
): string {
  const detailed = info.mode !== "simple";

  const t = quote.totals;
  const services = [
    { desc: "Serviço de CNC Furação", setor: "FURACAO", qtd: `${t.holesSmall + t.holesLarge} UN`, price: t.holesCost },
    { desc: "Serviço de Corte Nesting", setor: "CORTE", qtd: `${n2(t.cutMeters)} M`, price: t.cutCost },
    { desc: "Serviço de Rasgos / Canais", setor: "USINAGEM", qtd: `${n2(t.grooveMeters)} M`, price: t.grooveCost },
    { desc: "Serviço de Fita de Borda", setor: "LAMINACAO", qtd: `${n2(t.bandingMeters)} ML`, price: t.bandingCost },
  ].filter((s) => s.price > 0 || s.qtd.startsWith("0") === false);

  const rows = quote.rows
    .map(
      (r) => `<tr>
      <td>${esc(r.code)}</td><td class="l">${esc(r.name)}</td><td>${r.quantity}</td>
      <td>${esc(r.thickness)}</td><td>${n2(r.cutMeters)}</td><td>${n2(r.bandingMeters)}</td>
      <td>${r.holesSmall + r.holesLarge}</td><td>${n2(r.grooveMeters)}</td><td class="b">${brl(r.total)}</td></tr>`,
    )
    .join("");

  const date = new Date().toLocaleString("pt-BR");

  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<title>Orçamento — ${esc(info.projectName)}</title>
<style>
  @page { size: A4 portrait; margin: 12mm; }
  * { box-sizing: border-box; }
  body { font-family: "Segoe UI", Arial, sans-serif; color: #1f2937; margin: 0; font-size: 11px; }
  h1 { font-size: 18px; margin: 0 0 2px; color: #14213d; }
  .meta { font-size: 11px; color: #4b5563; margin-bottom: 14px; }
  .card { border: 1.5px solid #e77b28; border-radius: 6px; overflow: hidden; margin-bottom: 16px; }
  .card > h2 { font-size: 14px; margin: 0; padding: 10px 12px; color: #14213d; background: #fff; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border-top: 1px solid #e77b28; padding: 6px 8px; text-align: center; }
  th { background: #fdf6ef; font-size: 10px; letter-spacing: .04em; text-transform: uppercase; color: #14213d; }
  td.l, th.l { text-align: left; }
  td.b { font-weight: 600; }
  tfoot td { background: #fdf6ef; font-weight: 700; font-size: 12px; color: #14213d; }
  .detail th, .detail td { border-top: 1px solid #e5e7eb; padding: 4px 6px; font-size: 10px; }
  .detail th { background: #f3f4f6; }
  .note { font-size: 10px; color: #6b7280; margin-top: 8px; }
</style></head><body>
<h1>Orçamento de produção</h1>
<div class="meta">
  <strong>${esc(info.projectName)}</strong>${info.client ? ` · Cliente: ${esc(info.client)}` : ""}${
    info.projectRef ? ` · Ref.: ${esc(info.projectRef)}` : ""
  }<br>Emitido em ${date} · ${quote.rows.length} peças orçadas
</div>

<div class="card">
  <h2>Serviços</h2>
  <table>
    <thead><tr><th>Item</th><th>Qtd</th><th class="l">Descrição</th><th>Setor</th><th>Preço</th></tr></thead>
    <tbody>
      ${services
        .map(
          (s, i) =>
            `<tr><td>${i + 1}</td><td>${esc(s.qtd)}</td><td class="l">${esc(s.desc)}</td><td>${esc(
              s.setor,
            )}</td><td class="b">${brl(s.price)}</td></tr>`,
        )
        .join("")}
    </tbody>
    <tfoot><tr><td colspan="4">Total</td><td>${brl(t.total)}</td></tr></tfoot>
  </table>
</div>

${
  detailed
    ? `<div class="card">
  <h2>Detalhamento por peça</h2>
  <table class="detail">
    <thead><tr><th>Código</th><th class="l">Peça</th><th>Qtd</th><th>Esp.</th><th>Corte (ml)</th><th>Fita (ml)</th><th>Furos</th><th>Rasgos (ml)</th><th>Total</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
</div>`
    : ""
}
${


  quote.skipped.length
    ? `<p class="note">Fora do orçamento: ${quote.skipped
        .map((s) => `${esc(s.code)} (${esc(s.reason)})`)
        .join(", ")}</p>`
    : ""
}
<p class="note">Valores calculados por medida real: corte pelo perímetro, fita pelas bordas marcadas, furos por unidade e rasgos pelo comprimento usinado.</p>
<script>window.onload = () => { window.focus(); window.print(); };<\/script>
</body></html>`;
}
