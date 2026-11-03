import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/cnc/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addMember, changeMemberRole, listMembers, removeMember, updateOrganization, type OrgRole } from "@/lib/saas.functions";
import { ROLE_LABEL, useAccount } from "@/lib/use-account";

export const Route = createFileRoute("/_authenticated/empresa")({
  head: () => ({ meta: [{ title: "Minha empresa — Nestor Corte Pro" }, { name: "description", content: "Dados e usuários da empresa." }, { property: "og:title", content: "Minha empresa — Nestor Corte Pro" }, { property: "og:description", content: "Dados e usuários da empresa no Nestor Corte Pro." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
  component: Empresa,
});

function Empresa() {
  const { data: acc } = useAccount();
  const qc = useQueryClient();
  const isAdmin = acc?.role === "admin";
  const members = useQuery({ queryKey: ["members"], queryFn: useServerFn(listMembers) });
  const saveOrg = useServerFn(updateOrganization);
  const add = useServerFn(addMember);
  const change = useServerFn(changeMemberRole);
  const remove = useServerFn(removeMember);
  const [form, setForm] = useState({ name: "", document: "", email: "", phone: "" });
  const [invite, setInvite] = useState<{ email: string; role: OrgRole }>({ email: "", role: "user" });
  useEffect(() => {
    const o = acc?.organization;
    if (o) setForm({ name: o.name, document: o.document ?? "", email: o.email ?? "", phone: o.phone ?? "" });
  }, [acc?.organization]);

  async function run(fn: () => Promise<unknown>, ok: string) {
    try { await fn(); await qc.invalidateQueries({ queryKey: ["members"] }); await qc.invalidateQueries({ queryKey: ["account"] }); toast.success(ok); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Falha"); }
  }
  if (!acc) return <p className="text-sm text-muted-foreground">Carregando…</p>;
  const n = (v: string) => (v.trim() ? v.trim() : null);

  return (
    <div className="company-page max-w-3xl space-y-4">
      <PageHeader title="Minha empresa" />
      <section className="grid gap-3 rounded-lg border border-border bg-card p-4 sm:grid-cols-2">
        {(["name", "document", "email", "phone"] as const).map((k) => (
          <div key={k}><Label>{{ name: "Nome", document: "CNPJ / CPF", email: "E-mail", phone: "Telefone" }[k]}</Label>
            <Input disabled={!isAdmin} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></div>
        ))}
        {isAdmin && <Button className="self-end justify-self-start" onClick={() => run(() => saveOrg({ data: { name: form.name.trim(), document: n(form.document), email: n(form.email), phone: n(form.phone) } }), "Empresa atualizada.")}>Salvar</Button>}
      </section>
      <section className="rounded-lg border border-border bg-card p-4 text-sm">
        <h2 className="mb-2 font-semibold">Usuários</h2>
        {isAdmin && (
          <div className="mb-3 flex flex-wrap items-end gap-2">
            <div className="flex-1"><Label>E-mail de uma conta já criada</Label><Input value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} /></div>
            <RoleSelect value={invite.role} onChange={(role) => setInvite({ ...invite, role })} />
            <Button onClick={() => run(() => add({ data: invite }), "Usuário adicionado.")}>Adicionar</Button>
          </div>
        )}
        {members.data?.map((m) => (
          <div key={m.id} className="flex items-center gap-2 border-b border-border/50 py-2">
            <div className="min-w-0 flex-1"><p className="truncate">{m.profile?.name || m.profile?.email || m.user_id}</p><p className="tech-label">{m.profile?.email}</p></div>
            {isAdmin && m.user_id !== acc.userId
              ? <><RoleSelect value={m.role as OrgRole} onChange={(role) => run(() => change({ data: { userId: m.user_id, role } }), "Nível alterado.")} />
                  <Button variant="ghost" size="sm" aria-label="Remover" onClick={() => confirm("Remover este usuário da empresa?") && run(() => remove({ data: { userId: m.user_id } }), "Usuário removido.")}><Trash2 /></Button></>
              : <span className="text-muted-foreground">{ROLE_LABEL[m.role]}</span>}
          </div>
        ))}
      </section>
    </div>
  );
}

function RoleSelect({ value, onChange }: { value: OrgRole; onChange: (r: OrgRole) => void }) {
  return <select className="h-9 rounded border border-input bg-background px-2 text-sm" value={value} onChange={(e) => onChange(e.target.value as OrgRole)}>
    {(["admin", "user", "viewer"] as const).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
  </select>;
}
