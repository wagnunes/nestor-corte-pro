import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { PageHeader } from "@/components/cnc/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { updateProfileName } from "@/lib/saas.functions";
import { ROLE_LABEL, useAccount } from "@/lib/use-account";

export const Route = createFileRoute("/_authenticated/conta")({
  head: () => ({ meta: [{ title: "Minha conta — Nestor Corte Pro" }, { name: "description", content: "Dados da sua conta no Nestor Corte Pro." }, { property: "og:title", content: "Minha conta — Nestor Corte Pro" }, { property: "og:description", content: "Dados da sua conta no Nestor Corte Pro." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
  component: Conta,
});

function Conta() {
  const { data } = useAccount();
  const qc = useQueryClient();
  const save = useServerFn(updateProfileName);
  const [name, setName] = useState("");
  useEffect(() => setName(data?.profile?.name ?? ""), [data?.profile?.name]);
  if (!data) return <p className="text-sm text-muted-foreground">Carregando…</p>;
  return (
    <div className="account-page max-w-md space-y-4">
      <PageHeader title="Minha conta" />
      <div className="space-y-3 rounded-lg border border-border bg-card p-4 text-sm">
        <div><Label>Nome</Label><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></div>
        <p><span className="tech-label">E-mail </span>{data.email ?? "NÃO INFORMADO"}</p>
        <p><span className="tech-label">Empresa </span>{data.organization.name}</p>
        <p><span className="tech-label">Nível de acesso </span>{data.isPlatformAdmin ? "Super administrador" : ROLE_LABEL[data.role]}</p>
        <Button onClick={async () => { try { await save({ data: { name } }); await qc.invalidateQueries({ queryKey: ["account"] }); toast.success("Conta atualizada."); } catch (e) { toast.error(e instanceof Error ? e.message : "Falha"); } }}>Salvar</Button>
      </div>
    </div>
  );
}
