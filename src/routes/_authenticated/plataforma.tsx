import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { PageHeader } from "@/components/cnc/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { platformDashboard, platformUpdateOrg, platformUpdatePlan, platformUpdateSettings, type SubStatus } from "@/lib/saas.functions";
import { fmtDate, fmtMoney, STATUS_LABEL, useAccount } from "@/lib/use-account";

export const Route = createFileRoute("/_authenticated/plataforma")({
  head: () => ({ meta: [{ title: "Painel da Plataforma — Nestor Corte Pro" }, { name: "description", content: "Empresas, planos e assinaturas da plataforma." }] }),
  component: Plataforma,
});

type Dash = Awaited<ReturnType<typeof platformDashboard>>;

function Plataforma() {
  const { data: acc } = useAccount();
  const qc = useQueryClient();
  const dash = useQuery({ queryKey: ["platform"], queryFn: useServerFn(platformDashboard), enabled: !!acc?.isPlatformAdmin });
  const updOrg = useServerFn(platformUpdateOrg);
  if (acc && !acc.isPlatformAdmin) return <p className="text-sm text-destructive">Acesso negado.</p>;
  if (!dash.data) return <p className="text-sm text-muted-foreground">Carregando…</p>;
  const { stats, organizations, plans } = dash.data;
  const run = async (fn: () => Promise<unknown>) => {
    try { await fn(); await qc.invalidateQueries({ queryKey: ["platform"] }); toast.success("Atualizado."); } catch (e) { toast.error(e instanceof Error ? e.message : "Falha"); }
  };
  return (
    <div className="space-y-4">
      <PageHeader title="Painel da Plataforma" />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {([["Empresas", stats.organizations], ["Empresas ativas", stats.activeOrgs], ["Em teste", stats.trial], ["Assinaturas ativas", stats.activeSubs], ["Vencidas", stats.expiredSubs], ["Usuários", stats.users], ["Receita mensal", fmtMoney(stats.mrr)]] as const).map(([k, v]) => (
          <div key={k} className="rounded-lg border border-border bg-card p-3"><p className="tech-label">{k}</p><p className="font-display text-xl font-semibold">{v}</p></div>
        ))}
      </div>
      <section className="overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="text-left text-muted-foreground"><tr>{["Empresa", "Plano", "Status", "Usuários", "Criação", "Expiração", "Assinatura", "Ações"].map((h) => <th key={h} className="p-2">{h}</th>)}</tr></thead>
          <tbody>{organizations.map((o) => (
            <tr key={o.id} className="border-t border-border/50">
              <td className="p-2">{o.name}</td>
              <td className="p-2"><select className="rounded border border-input bg-background px-1" value={o.subscription?.plan_id ?? ""} onChange={(e) => run(() => updOrg({ data: { organizationId: o.id, planId: e.target.value || null } }))}>
                <option value="">—</option>{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></td>
              <td className="p-2">{o.status === "active" ? "Ativa" : "Bloqueada"}</td>
              <td className="p-2">{o.users}</td>
              <td className="p-2">{fmtDate(o.created_at)}</td>
              <td className="p-2"><input type="date" className="rounded border border-input bg-background px-1" value={o.subscription?.expires_at?.slice(0, 10) ?? ""} onChange={(e) => run(() => updOrg({ data: { organizationId: o.id, expiresAt: e.target.value ? new Date(e.target.value + "T23:59:59").toISOString() : null } }))} /></td>
              <td className="p-2"><select className="rounded border border-input bg-background px-1" value={o.subscription?.status ?? "EXPIRED"} onChange={(e) => run(() => updOrg({ data: { organizationId: o.id, subStatus: e.target.value as SubStatus } }))}>
                {Object.keys(STATUS_LABEL).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select>
                {o.effectiveStatus !== o.subscription?.status && <span className="ml-1 text-xs text-warning">({STATUS_LABEL[o.effectiveStatus]})</span>}</td>
              <td className="p-2">{o.id !== acc?.organization.id && <Button size="sm" variant="outline" onClick={() => run(() => updOrg({ data: { organizationId: o.id, orgStatus: o.status === "active" ? "blocked" : "active" } }))}>{o.status === "active" ? "Bloquear" : "Ativar"}</Button>}</td>
            </tr>
          ))}</tbody>
        </table>
      </section>
      <SettingsCard dash={dash.data} onDone={() => qc.invalidateQueries({ queryKey: ["platform"] })} />
      <div className="grid gap-3 lg:grid-cols-2">{plans.map((p) => <PlanCard key={p.id} plan={p} onDone={() => qc.invalidateQueries({ queryKey: ["platform"] })} />)}</div>
    </div>
  );
}

function SettingsCard({ dash, onDone }: { dash: Dash; onDone: () => void }) {
  const save = useServerFn(platformUpdateSettings);
  const [s, setS] = useState({ trial_days: 14, trial_plan_code: "teste", cancel_policy: "end_of_period" as "end_of_period" | "immediate" });
  useEffect(() => { if (dash.settings) setS({ trial_days: dash.settings.trial_days, trial_plan_code: dash.settings.trial_plan_code, cancel_policy: dash.settings.cancel_policy as "end_of_period" }); }, [dash.settings]);
  return (
    <section className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-card p-4 text-sm">
      <h2 className="w-full font-semibold">Período de teste e cancelamento</h2>
      <div><Label>Dias de teste</Label><Input type="number" className="w-24" value={s.trial_days} onChange={(e) => setS({ ...s, trial_days: Number(e.target.value) })} /></div>
      <div><Label>Plano do teste</Label><select className="h-9 rounded border border-input bg-background px-2" value={s.trial_plan_code} onChange={(e) => setS({ ...s, trial_plan_code: e.target.value })}>{dash.plans.map((p) => <option key={p.id} value={p.code}>{p.name}</option>)}</select></div>
      <div><Label>Ao cancelar</Label><select className="h-9 rounded border border-input bg-background px-2" value={s.cancel_policy} onChange={(e) => setS({ ...s, cancel_policy: e.target.value as "immediate" })}><option value="end_of_period">Manter acesso até o fim do período pago</option><option value="immediate">Bloquear imediatamente</option></select></div>
      <Button onClick={async () => { try { await save({ data: s }); onDone(); toast.success("Configurações salvas."); } catch (e) { toast.error(e instanceof Error ? e.message : "Falha"); } }}>Salvar</Button>
    </section>
  );
}

const LIMITS = ["max_users", "max_projects", "max_offcuts", "storage_mb"];
const FEATURES = ["nesting", "cnc_export", "reports", "pen_marking", "admin"];

function PlanCard({ plan, onDone }: { plan: Dash["plans"][number]; onDone: () => void }) {
  const save = useServerFn(platformUpdatePlan);
  const lim = plan.limits as Record<string, number>;
  const feat = plan.features as Record<string, boolean>;
  const [f, setF] = useState({
    name: plan.name, description: plan.description ?? "",
    monthly: plan.monthly_price?.toString() ?? "", yearly: plan.yearly_price?.toString() ?? "",
    limits: Object.fromEntries(LIMITS.map((k) => [k, lim[k]?.toString() ?? ""])),
    features: Object.fromEntries(FEATURES.map((k) => [k, !!feat[k]])),
    active: plan.status === "active",
  });
  const num = (v: string) => (v.trim() === "" ? null : Number(v.replace(",", ".")));
  return (
    <section className="space-y-2 rounded-lg border border-border bg-card p-4 text-sm">
      <div className="flex gap-2"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /><label className="flex items-center gap-1 whitespace-nowrap"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Ativo</label></div>
      <Input placeholder="Descrição" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      <div className="grid grid-cols-2 gap-2"><div><Label>Mensal (R$)</Label><Input value={f.monthly} placeholder="A definir" onChange={(e) => setF({ ...f, monthly: e.target.value })} /></div><div><Label>Anual (R$)</Label><Input value={f.yearly} placeholder="A definir" onChange={(e) => setF({ ...f, yearly: e.target.value })} /></div></div>
      <div className="grid grid-cols-2 gap-2">{LIMITS.map((k) => <div key={k}><Label className="tech-label">{k}</Label><Input value={f.limits[k]} placeholder="Ilimitado" onChange={(e) => setF({ ...f, limits: { ...f.limits, [k]: e.target.value } })} /></div>)}</div>
      <div className="flex flex-wrap gap-3">{FEATURES.map((k) => <label key={k} className="flex items-center gap-1"><input type="checkbox" checked={f.features[k]} onChange={(e) => setF({ ...f, features: { ...f.features, [k]: e.target.checked } })} /> {k}</label>)}</div>
      <Button size="sm" onClick={async () => {
        try {
          await save({ data: { id: plan.id, name: f.name, description: f.description || null, monthly_price: num(f.monthly), yearly_price: num(f.yearly), limits: Object.fromEntries(LIMITS.map((k) => [k, num(f.limits[k]!)])), features: f.features, status: f.active ? "active" : "inactive" } });
          onDone(); toast.success("Plano salvo.");
        } catch (e) { toast.error(e instanceof Error ? e.message : "Falha"); }
      }}>Salvar plano</Button>
    </section>
  );
}
