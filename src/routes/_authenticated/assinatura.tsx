import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import QRCode from "qrcode";
import { listMyPayments } from "@/lib/saas.functions";
import { PageHeader } from "@/components/cnc/AppShell";
import { Button } from "@/components/ui/button";
import { fmtDate, fmtMoney, STATUS_LABEL, useAccount } from "@/lib/use-account";
import { buildPixPayload, pixFromOrg } from "@/lib/pix";

export const Route = createFileRoute("/_authenticated/assinatura")({
  head: () => ({ meta: [{ title: "Minha assinatura — Nestor Corte Pro" }, { name: "description", content: "Plano, situação e limites da assinatura da empresa." }] }),
  component: Assinatura,
});

const LIMIT_LABEL: Record<string, string> = { max_users: "Usuários", max_projects: "Projetos", max_offcuts: "Sobras em estoque", max_machines: "Máquinas cadastradas", storage_mb: "Armazenamento (MB)" };
const FEATURE_LABEL: Record<string, string> = { nesting: "Nesting", cnc_export: "Exportação CNC", reports: "Relatórios", pen_marking: "Marcação com caneta", admin: "Recursos administrativos" };
const soon = () => toast.info("Esta função será disponibilizada em breve.");

function Assinatura() {
  const { data, isLoading } = useAccount();
  const pays = useQuery({ queryKey: ["my-payments"], queryFn: useServerFn(listMyPayments) });
  if (isLoading || !data) return <p className="text-sm text-muted-foreground">Carregando…</p>;
  const sub = data.subscription;
  const plan = sub?.plan;
  const limits = { ...((plan?.limits ?? {}) as Record<string, number>), ...((data.organization as { limits?: Record<string, number> }).limits ?? {}) };
  const features = (plan?.features ?? {}) as Record<string, boolean>;
  const isAdmin = data.role === "admin";
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title="Minha assinatura" actions={isAdmin && <><Button onClick={soon}>Fazer upgrade</Button><Button variant="outline" onClick={soon}>Alterar plano</Button><Button variant="outline" onClick={soon}>Cancelar assinatura</Button></>} />
      <section className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-card p-4 text-sm sm:grid-cols-3">
        <Info k="Plano atual" v={plan?.name ?? "NÃO INFORMADO"} />
        <Info k="Situação" v={STATUS_LABEL[data.effectiveStatus] ?? data.effectiveStatus} />
        <Info k="Valor mensal" v={fmtMoney(plan?.monthly_price)} />
        <Info k="Início" v={fmtDate(sub?.started_at)} />
        <Info k="Renovação" v={fmtDate(sub?.current_period_end)} />
        <Info k="Expiração" v={sub?.expires_at ? fmtDate(sub.expires_at) : "Sem expiração"} />
        <Info k="Usuários" v={`${data.memberCount}${limits["max_users"] ? ` de ${limits["max_users"]}` : ""}`} />
      </section>
      <section className="rounded-lg border border-border bg-card p-4 text-sm">
        <h2 className="mb-2 font-semibold">Limites do plano</h2>
        {Object.keys(LIMIT_LABEL).map((k) => <p key={k} className="flex justify-between border-b border-border/50 py-1"><span>{LIMIT_LABEL[k]}</span><span>{limits[k] ?? "Ilimitado"}</span></p>)}
      </section>
      <section className="rounded-lg border border-border bg-card p-4 text-sm">
        <h2 className="mb-2 font-semibold">Recursos disponíveis</h2>
        {Object.keys(FEATURE_LABEL).map((k) => <p key={k} className="flex justify-between border-b border-border/50 py-1"><span>{FEATURE_LABEL[k]}</span><span className={features[k] ? "text-success" : "text-muted-foreground"}>{features[k] ? "Incluído" : "Não incluído"}</span></p>)}
      </section>
      <PixSection org={data.organization} amount={plan?.monthly_price ? Number(plan.monthly_price) : null} />
      <section className="rounded-lg border border-border bg-card p-4 text-sm">
        <h2 className="mb-2 font-semibold">Histórico de pagamentos</h2>
        {!pays.data?.length ? <p className="text-muted-foreground">Nenhum pagamento registrado.</p> : pays.data.map((p) => (
          <p key={p.id} className="flex justify-between gap-2 border-b border-border/50 py-1"><span>{fmtDate(p.paid_at ?? p.created_at)} · {p.method === "pix" ? "Pix" : (p.method ?? "—")}</span><span>{fmtMoney(p.amount)}</span><span className={p.status === "paid" ? "text-success" : "text-muted-foreground"}>{p.status === "paid" ? "Pago" : p.status}</span></p>
        ))}
      </section>
    </div>
  );
}

function Info({ k, v }: { k: string; v: string }) {
  return <div><p className="tech-label">{k}</p><p className="font-medium">{v}</p></div>;
}

function PixSection({ org, amount }: { org: unknown; amount: number | null }) {
  const pix = pixFromOrg(org);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [payload, setPayload] = useState("");
  useEffect(() => {
    if (!pix) return;
    const p = buildPixPayload(pix, amount);
    setPayload(p);
    if (canvasRef.current) QRCode.toCanvas(canvasRef.current, p, { width: 200, margin: 1 }).catch(() => {});
  }, [pix?.key, pix?.name, pix?.city, amount]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!pix) return null;
  const copy = async () => {
    try { await navigator.clipboard.writeText(payload); toast.success("Código Pix copiado."); }
    catch { toast.error("Não foi possível copiar."); }
  };
  return (
    <section className="rounded-lg border border-border bg-card p-4 text-sm">
      <h2 className="mb-2 font-semibold">Pagamento via Pix</h2>
      <div className="flex flex-col items-start gap-4 sm:flex-row">
        <canvas ref={canvasRef} className="rounded border border-border bg-white p-1" width={200} height={200} />
        <div className="min-w-0 flex-1 space-y-2">
          <p>Aponte a câmera do celular para o QR Code{amount ? ` e pague ${fmtMoney(amount)}` : ""}. Após o pagamento, envie o comprovante para liberarmos sua assinatura.</p>
          <p className="break-all rounded border border-border/60 bg-background p-2 font-mono text-xs text-muted-foreground">{payload}</p>
          <Button size="sm" variant="outline" onClick={copy}>Copiar código Pix</Button>
        </div>
      </div>
    </section>
  );
}
