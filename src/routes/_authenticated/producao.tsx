import { createFileRoute, Link } from "@tanstack/react-router";
import { useAccount } from "@/lib/use-account";
import { OPERATOR_PLAN_CODE } from "@/lib/operator-plan";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ScanBarcode, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/cnc/AppShell";
import { consumeOffcutByScan } from "@/lib/offcuts.functions";

export const Route = createFileRoute("/_authenticated/producao")({
  component: ProducaoPage,
  head: () => ({ meta: [{ title: "Produção — Baixa de sobras | Nestor Corte Pro" }, { name: "description", content: "Confirme a produção e registre a baixa de sobras no Nestor Corte Pro." }, { property: "og:title", content: "Produção — Baixa de sobras | Nestor Corte Pro" }, { property: "og:description", content: "Confirme a produção e registre a baixa de sobras no Nestor Corte Pro." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
});

type Outcome = {
  kind: "consumed" | "already_consumed" | "error";
  message: string;
  material?: string;
  dimensions?: string;
};

/** Leitor USB age como teclado: ao receber Enter, baixa imediatamente.
 * Não aceita etiqueta antiga só com dimensões; o ID precisa ser do estoque.
 */
function ProducaoPage() {
  const consume = useServerFn(consumeOffcutByScan);
  const account = useAccount();
  const isOperator = account.data?.subscription?.plan?.code === OPERATOR_PLAN_CODE && !account.data?.isPlatformAdmin;
  const qc = useQueryClient();
  const [barcode, setBarcode] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Outcome | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const processing = useRef(false);

  async function scan() {
    const scanned = barcode.trim();
    if (!scanned || processing.current) return;
    processing.current = true;
    setBusy(true);
    setResult(null);
    try {
      const response = await consume({ data: { barcode: scanned } });
      const row = response.offcut;
      setResult({
        kind: response.status === "consumed" ? "consumed" : "already_consumed",
        message: response.status === "consumed"
          ? "Baixa registrada automaticamente. Sobra consumida no projeto reservado."
          : "Esta sobra já foi consumida anteriormente. Nenhuma segunda baixa foi registrada.",
        material: row.material,
        dimensions: `${row.width} × ${row.height} × ${row.thickness} mm`,
      });
      await qc.invalidateQueries({ queryKey: ["offcuts"] });
    } catch (err) {
      setResult({ kind: "error", message: err instanceof Error ? err.message : "Não foi possível dar baixa nesta sobra." });
    } finally {
      setBarcode("");
      setBusy(false);
      processing.current = false;
      requestAnimationFrame(() => input.current?.focus());
    }
  }

  return (
    <div className="offcut-scanner-page space-y-4">
      <PageHeader title="Produção · Baixa de sobras"
        description="Bipe a etiqueta com ID único para dar baixa automaticamente na sobra já reservada pelo nesting salvo."
        actions={!isOperator ? <Button asChild size="sm" variant="outline"><Link to="/estoque">Consultar estoque</Link></Button> : undefined} />
      <section className="panel mx-auto max-w-2xl space-y-4 p-5">
        <div className="flex items-center gap-2">
          <ScanBarcode className="size-6 text-primary" />
          <h2 className="font-semibold">Bipar sobra na produção</h2>
        </div>
        <label htmlFor="offcut-production-barcode" className="block text-sm text-muted-foreground">
          Código de barras da etiqueta cadastrada (SBR1 + ID único)
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input id="offcut-production-barcode" ref={input} autoFocus autoComplete="off"
            aria-label="Bipar sobra na produção"
            placeholder="Aponte o leitor para o código de barras da sobra"
            value={barcode} disabled={busy} onChange={(e) => setBarcode(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void scan(); } }}
            className="min-w-0 flex-1 font-mono" />
          <Button onClick={() => void scan()} disabled={busy || !barcode.trim()}>
            {busy ? "Registrando…" : "Processar leitura"}
          </Button>
        </div>
        {result && (
          <div role="status" aria-live="polite"
            className={`rounded-md border p-4 ${result.kind === "consumed" ? "border-success/50 bg-success/10"
              : result.kind === "already_consumed" ? "border-warning/50 bg-warning/10"
                : "border-destructive/50 bg-destructive/10"}`}>
            <div className="flex items-start gap-2">
              {result.kind === "consumed" ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" />
                : result.kind === "already_consumed" ? <AlertTriangle className="mt-0.5 size-5 shrink-0 text-warning" />
                  : <XCircle className="mt-0.5 size-5 shrink-0 text-destructive" />}
              <div>
                <p className="font-semibold">{result.message}</p>
                {result.material && <p className="mt-1 text-sm">{result.material} · {result.dimensions}</p>}
              </div>
            </div>
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          A leitura com Enter realiza a baixa sem confirmação adicional. Etiquetas antigas apenas com medidas
          não dão baixa: {isOperator ? "solicite ao responsável uma etiqueta com ID único." : "reimprima a etiqueta com ID único na tela Estoque."} O projeto precisa estar
          salvo com a sobra reservada antes de iniciar o corte.
        </p>
      </section>
    </div>
  );
}
