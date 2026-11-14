import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { PageHeader } from "@/components/cnc/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { platformDashboard, platformCreateOperatorPlan, platformListReceipts, platformRecordPix, platformRejectReceipt, platformUpdateOrg, platformUpdatePlan, platformUpdateSettings, type SubStatus } from "@/lib/saas.functions";
import { OPERATOR_PLAN_CODE, OPERATOR_ALLOWED_MODULES } from "@/lib/operator-plan";
import { MODULES } from "@/lib/modules";
import { fmtDate, fmtMoney, STATUS_LABEL, useAccount } from "@/lib/use-account";

export const Route = createFileRoute("/_authenticated/plataforma")({
  head: () => ({ meta: [{ title: "Painel da Plataforma — Nestor Corte Pro" }, { name: "description", content: "Empresas, planos e assinaturas da plataforma." }, { property: "og:title", content: "Painel da Plataforma — Nestor Corte Pro" }, { property: "og:description", content: "Empresas, planos e assinaturas da plataforma." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
  component: Plataforma,
});

type Dash = Awaited<ReturnType<typeof platformDashboard>>;

function Plataforma() {
  const { data: acc } = useAccount();
  const qc = useQueryClient();
  const dash = useQuery({ queryKey: ["platform"], queryFn: useServerFn(platformDashboard), enabled: !!acc?.isPlatformAdmin });
  const updOrg = useServerFn(platformUpdateOrg);
  const createOperatorPlan = useServerFn(platformCreateOperatorPlan);
  const [creatingOperator,setCreatingOperator] = useState(false);
  const [custom, setCustom] = useState<Dash["organizations"][number] | null>(null);
  const [pix, setPix] = useState<Dash["organizations"][number] | null>(null);
  const [receipt, setReceipt] = useState<{ id: string; amount: number | null } | null>(null);
  const receipts = useQuery({ queryKey: ["platform-receipts"], queryFn: useServerFn(platformListReceipts), enabled: !!acc?.isPlatformAdmin });
  const reject = useServerFn(platformRejectReceipt);
  if (acc && !acc.isPlatformAdmin) return <p className="text-sm text-destructive">Acesso negado.</p>;
  if (!dash.data) return <p className="text-sm text-muted-foreground">Carregando…</p>;
  const { stats, organizations, plans } = dash.data;
  const run = async (fn: () => Promise<unknown>) => {
    try { await fn(); await qc.invalidateQueries({ queryKey: ["platform"] }); toast.success("Atualizado."); } catch (e) { toast.error(e instanceof Error ? e.message : "Falha"); }
  };
  return (
    <div className="platform-page space-y-4">
      <PageHeader title="Painel da Plataforma" />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
        {([["Empresas", stats.organizations], ["Empresas ativas", stats.activeOrgs], ["Em teste", stats.trial], ["Assinaturas ativas", stats.activeSubs], ["Vencidas", stats.expiredSubs], ["Usuários", stats.users], ["Receita mensal", fmtMoney(stats.mrr)], ["Comprovantes pendentes", receipts.data?.length ?? 0]] as const).map(([k, v]) => (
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
              <td className="flex gap-1 p-2"><Button size="sm" variant="outline" onClick={() => setCustom(o)}>Personalizar</Button><Button size="sm" variant="outline" onClick={() => setPix(o)}>Lançar Pix</Button>{o.id !== acc?.organization.id && <Button size="sm" variant="outline" onClick={() => run(() => updOrg({ data: { organizationId: o.id, orgStatus: o.status === "active" ? "blocked" : "active" } }))}>{o.status === "active" ? "Bloquear" : "Ativar"}</Button>}</td>
            </tr>
          ))}</tbody>
        </table>
      </section>
      {!!receipts.data?.length && <section className="overflow-x-auto rounded-lg border border-border bg-card p-3 text-sm">
        <h2 className="mb-2 font-semibold">Comprovantes pendentes</h2>
        <table className="w-full"><thead className="text-left text-muted-foreground"><tr>{["Empresa", "Enviado em", "Valor", "Observação", "Ações"].map((h) => <th key={h} className="p-2">{h}</th>)}</tr></thead>
          <tbody>{receipts.data.map((r) => { const org = organizations.find((o) => o.id === r.organization_id); return (
            <tr key={r.id} className="border-t border-border/50">
              <td className="p-2">{org?.name ?? "—"}</td><td className="p-2">{fmtDate(r.created_at)}</td><td className="p-2">{fmtMoney(r.amount)}</td><td className="p-2">{r.note ?? "—"}</td>
              <td className="flex gap-1 p-2">
                {r.url && <Button size="sm" variant="outline" asChild><a href={r.url} target="_blank" rel="noreferrer">Ver arquivo</a></Button>}
                <Button size="sm" disabled={!org} onClick={() => { if (org) { setReceipt({ id: r.id, amount: r.amount }); setPix(org); } }}>Aprovar</Button>
                <Button size="sm" variant="outline" onClick={() => { const reason = window.prompt("Motivo da recusa:"); if (reason?.trim()) run(async () => { await reject({ data: { id: r.id, reason: reason.trim() } }); await qc.invalidateQueries({ queryKey: ["platform-receipts"] }); }); }}>Recusar</Button>
              </td>
            </tr>); })}</tbody></table>
      </section>}
      {pix && <PixDialog org={pix} plans={plans} receipt={receipt} onClose={() => { setPix(null); setReceipt(null); }} onDone={() => { qc.invalidateQueries({ queryKey: ["platform"] }); qc.invalidateQueries({ queryKey: ["platform-receipts"] }); }} />}
      {custom && <OrgCustomize org={custom} plans={plans} onClose={() => setCustom(null)} onDone={() => qc.invalidateQueries({ queryKey: ["platform"] })} />}
      <SettingsCard dash={dash.data} onDone={() => qc.invalidateQueries({ queryKey: ["platform"] })} />
      <section className="rounded-lg border border-border bg-card p-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold">Plano Operador</h2>
            <p className="text-muted-foreground">
              Consulta de plano de corte, impressão de etiquetas e bipagem de sobras.
              Sem edição de peças, nesting, configuração CNC ou administração.
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              O plano é por empresa; não altera automaticamente assinaturas ou papéis dos usuários.
              Preço e limites ficam a definir.
            </p>
          </div>
          {plans.some(p=>p.code===OPERATOR_PLAN_CODE)
            ? <span role="status" className="rounded border border-success/40 px-3 py-2 text-success">Plano cadastrado — edite abaixo</span>
            : <Button disabled={creatingOperator} onClick={async()=>{
                setCreatingOperator(true);
                try{
                  const result=await createOperatorPlan();
                  await qc.invalidateQueries({queryKey:["platform"]});
                  toast.success(result.created?"Plano Operador criado.":"Plano Operador já cadastrado.");
                }catch(e){toast.error(e instanceof Error?e.message:"Falha ao criar plano.");}
                finally{setCreatingOperator(false);}
              }}>
                {creatingOperator?"Criando…":"Criar Plano Operador"}
              </Button>}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Módulos iniciais: {OPERATOR_ALLOWED_MODULES.map(key=>MODULES.find(m=>m.key===key)?.label??key).join(" · ")}.
          As demais funções iniciam bloqueadas.
        </p>
      </section>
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

const LIMITS = ["max_users", "max_projects", "max_offcuts", "max_machines", "storage_mb"];
const FEATURES = MODULES.map((m) => m.key as string);

function PlanCard({ plan, onDone }: { plan: Dash["plans"][number]; onDone: () => void }) {
  const save = useServerFn(platformUpdatePlan);
  const lim = plan.limits as Record<string, number>;
  const feat = plan.features as Record<string, boolean>;
  const [f, setF] = useState({
    name: plan.name, description: plan.description ?? "",
    monthly: plan.monthly_price?.toString() ?? "", yearly: plan.yearly_price?.toString() ?? "",
    limits: Object.fromEntries(LIMITS.map((k) => [k, lim[k]?.toString() ?? ""])),
    features: Object.fromEntries(FEATURES.map((k) => [k,
      feat[k] ?? (plan.code===OPERATOR_PLAN_CODE ? false : true)])),
    active: plan.status === "active",
  });
  const num = (v: string) => (v.trim() === "" ? null : Number(v.replace(",", ".")));
  return (
    <section className="space-y-2 rounded-lg border border-border bg-card p-4 text-sm">
      <div className="flex gap-2"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /><label className="flex items-center gap-1 whitespace-nowrap"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Ativo</label></div>
      <Input placeholder="Descrição" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      <div className="grid grid-cols-2 gap-2"><div><Label>Mensal (R$)</Label><Input value={f.monthly} placeholder="A definir" onChange={(e) => setF({ ...f, monthly: e.target.value })} /></div><div><Label>Anual (R$)</Label><Input value={f.yearly} placeholder="A definir" onChange={(e) => setF({ ...f, yearly: e.target.value })} /></div></div>
      <div className="grid grid-cols-2 gap-2">{LIMITS.map((k) => <div key={k}><Label className="tech-label">{k}</Label><Input value={f.limits[k]} placeholder="Ilimitado" onChange={(e) => setF({ ...f, limits: { ...f.limits, [k]: e.target.value } })} /></div>)}</div>
      <div className="flex flex-wrap gap-3">{FEATURES.map((k) => <label key={k} className="flex items-center gap-1"><input type="checkbox" checked={f.features[k]} onChange={(e) => setF({ ...f, features: { ...f.features, [k]: e.target.checked } })} /> {MODULES.find((m) => m.key === k)?.label ?? k}</label>)}</div>
      <Button size="sm" onClick={async () => {
        try {
          await save({ data: { id: plan.id, name: f.name, description: f.description || null, monthly_price: num(f.monthly), yearly_price: num(f.yearly), limits: Object.fromEntries(LIMITS.map((k) => [k, num(f.limits[k]!)])), features: f.features, status: f.active ? "active" : "inactive" } });
          onDone(); toast.success("Plano salvo.");
        } catch (e) { toast.error(e instanceof Error ? e.message : "Falha"); }
      }}>Salvar plano</Button>
    </section>
  );
}

function OrgCustomize({ org, plans, onClose, onDone }: { org: Dash["organizations"][number]; plans: Dash["plans"]; onClose: () => void; onDone: () => void }) {
  const save = useServerFn(platformUpdateOrg);
  const plan = plans.find((p) => p.id === (org.subscription?.plan_id ?? org.plan_id));
  const planFeat = (plan?.features ?? {}) as Record<string, boolean>;
  const planLim = (plan?.limits ?? {}) as Record<string, number>;
  const orgFeat = ((org as { features?: unknown }).features ?? {}) as Record<string, boolean>;
  const orgLim = ((org as { limits?: unknown }).limits ?? {}) as Record<string, number>;
  // "plan" = segue o plano; "on"/"off" = exceção da empresa.
  const [feat, setFeat] = useState<Record<string, "plan" | "on" | "off">>(Object.fromEntries(MODULES.map((m) => [m.key, orgFeat[m.key] === undefined ? "plan" : orgFeat[m.key] ? "on" : "off"])));
  const [lim, setLim] = useState<Record<string, string>>(Object.fromEntries(LIMITS.map((k) => [k, orgLim[k]?.toString() ?? ""])));
  const orgPix = ((org as { pix?: Record<string, unknown> }).pix ?? {}) as Record<string, string>;
  const [pixKey, setPixKey] = useState(orgPix["key"] ?? "");
  const [pixName, setPixName] = useState(orgPix["name"] ?? "");
  const [pixCity, setPixCity] = useState(orgPix["city"] ?? "");
  const submit = async () => {
    const features = Object.fromEntries(Object.entries(feat).filter(([, v]) => v !== "plan").map(([k, v]) => [k, v === "on"]));
    const limits = Object.fromEntries(Object.entries(lim).filter(([, v]) => v.trim() !== "").map(([k, v]) => [k, Math.max(0, Math.round(Number(v)))]));
    const pix = { key: pixKey.trim(), name: pixName.trim(), city: pixCity.trim() };
    try { await save({ data: { organizationId: org.id, features, limits, pix } }); onDone(); toast.success("Empresa personalizada."); onClose(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Falha"); }
  };
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-background/80 p-4" onClick={onClose}>
      <section className="max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-lg border border-border bg-card p-5 text-sm" onClick={(e) => e.stopPropagation()}>
        <div><h2 className="font-display text-lg font-semibold">Personalizar — {org.name}</h2><p className="text-xs text-muted-foreground">Plano: {plan?.name ?? "NÃO INFORMADO"}. Em branco / "Plano" = segue o plano.</p></div>
        <div>
          <p className="tech-label mb-2">Módulos</p>
          <div className="grid gap-1.5 sm:grid-cols-2">{MODULES.map((m) => (
            <label key={m.key} className="flex items-center justify-between gap-2 rounded border border-border/60 px-2 py-1">
              <span>{m.label}</span>
              <select className="rounded border border-input bg-background px-1 text-xs" value={feat[m.key]} onChange={(e) => setFeat({ ...feat, [m.key]: e.target.value as "plan" })}>
                <option value="plan">Plano ({(planFeat[m.key] ?? true) ? "liberado" : "bloqueado"})</option>
                <option value="on">Liberado</option>
                <option value="off">Bloqueado</option>
              </select>
            </label>
          ))}</div>
        </div>
        <div>
          <p className="tech-label mb-2">Limites da empresa</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{LIMITS.map((k) => (
            <div key={k}><Label className="tech-label">{LIMIT_LABEL[k] ?? k}</Label><Input type="number" min={0} value={lim[k]} placeholder={planLim[k] !== undefined ? `Plano: ${planLim[k]}` : "Plano: ilimitado"} onChange={(e) => setLim({ ...lim, [k]: e.target.value })} /></div>
          ))}</div>
        </div>
        <div>
          <p className="tech-label mb-2">Pagamento Pix (QR Code na tela Minha assinatura)</p>
          <div className="grid gap-2 sm:grid-cols-3">
            <div><Label className="tech-label">Chave Pix</Label><Input value={pixKey} placeholder="CPF, e-mail, telefone…" onChange={(e) => setPixKey(e.target.value)} /></div>
            <div><Label className="tech-label">Nome do recebedor</Label><Input value={pixName} placeholder="NESTOR CORTE PRO" onChange={(e) => setPixName(e.target.value)} /></div>
            <div><Label className="tech-label">Cidade</Label><Input value={pixCity} placeholder="SAO PAULO" onChange={(e) => setPixCity(e.target.value)} /></div>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">Sem chave, o QR Code não aparece para a empresa.</p>
        </div>
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Cancelar</Button><Button onClick={submit}>Salvar</Button></div>
      </section>
    </div>
  );
}

const LIMIT_LABEL: Record<string, string> = { max_users: "Usuários", max_projects: "Projetos", max_offcuts: "Sobras", max_machines: "Máquinas cadastradas", storage_mb: "Armazenamento (MB)" };

function PixDialog({ org, plans, receipt, onClose, onDone }: { org: Dash["organizations"][number]; plans: Dash["plans"]; receipt?: { id: string; amount: number | null } | null; onClose: () => void; onDone: () => void }) {
  const record = useServerFn(platformRecordPix);
  const plan = plans.find((p) => p.id === (org.subscription?.plan_id ?? org.plan_id));
  const [amount, setAmount] = useState(receipt?.amount?.toString() ?? plan?.monthly_price?.toString() ?? "");
  const [days, setDays] = useState("30");
  const [ref, setRef] = useState(receipt ? `Comprovante ${receipt.id.slice(0, 8)}` : "");
  const [busy, setBusy] = useState(false);
  const cur = org.subscription?.expires_at ? new Date(org.subscription.expires_at).getTime() : 0;
  const d = Math.round(Number(days));
  const preview = d > 0 ? new Date(Math.max(cur, Date.now()) + d * 86_400_000).toISOString() : null;
  const submit = async () => {
    const v = Number(amount.replace(",", "."));
    if (!(v > 0)) { toast.error("Informe o valor recebido."); return; }
    if (!(d > 0)) { toast.error("Informe os dias."); return; }
    setBusy(true);
    try { await record({ data: { organizationId: org.id, amount: v, days: d, reference: ref.trim() || null, ...(receipt ? { receiptId: receipt.id } : {}) } }); onDone(); toast.success("Pix registrado e assinatura ativada."); onClose(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Falha"); } finally { setBusy(false); }
  };
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-background/80 p-4" onClick={onClose}>
      <section className="w-full max-w-md space-y-3 rounded-lg border border-border bg-card p-5 text-sm" onClick={(e) => e.stopPropagation()}>
        <div><h2 className="font-display text-lg font-semibold">Lançar Pix — {org.name}</h2><p className="text-xs text-muted-foreground">Plano: {plan?.name ?? "NÃO INFORMADO"} · Vencimento atual: {org.subscription?.expires_at ? fmtDate(org.subscription.expires_at) : "sem data"}</p></div>
        <div><Label>Valor recebido (R$)</Label><Input value={amount} placeholder="0,00" onChange={(e) => setAmount(e.target.value)} /></div>
        <div><Label>Estender por (dias)</Label>
          <div className="mb-1 flex flex-wrap gap-1">{[["30", "+30 dias"], ["60", "+60 dias"], ["90", "+90 dias"], ["365", "+1 ano"]].map(([v, l]) => <Button key={v} size="sm" type="button" variant={days === v ? "default" : "outline"} onClick={() => setDays(v!)}>{l}</Button>)}</div>
          <Input type="number" min={1} value={days} onChange={(e) => setDays(e.target.value)} /></div>
        <div><Label>Código / comprovante do Pix (opcional)</Label><Input value={ref} onChange={(e) => setRef(e.target.value)} /></div>
        <p className="rounded border border-border/60 p-2">Novo vencimento: <b>{preview ? fmtDate(preview) : "—"}</b></p>
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Cancelar</Button><Button disabled={busy} onClick={submit}>Confirmar pagamento</Button></div>
      </section>
    </div>
  );
}
