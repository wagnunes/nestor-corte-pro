import { createFileRoute, Link, Outlet, redirect, useLocation } from "@tanstack/react-router";
import { Lock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/cnc/AppShell";
import { Button } from "@/components/ui/button";
import { moduleForPath } from "@/lib/modules";
import { STATUS_LABEL, useAccount } from "@/lib/use-account";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/auth" });
    return { user: data.user };
  },
  component: AuthenticatedLayout,
});

const ALWAYS_OPEN = ["/assinatura", "/conta", "/empresa", "/plataforma"];

function AuthenticatedLayout() {
  const { pathname } = useLocation();
  const account = useAccount();
  if (account.isPending) return <AppShell><div role="status" className="p-6 text-sm text-muted-foreground">Carregando permissões…</div></AppShell>;
  if (account.isError || !account.data) return <AppShell><div role="alert" className="mx-auto max-w-lg space-y-3 p-6">
    <h1 className="text-lg font-semibold">Não foi possível verificar suas permissões</h1>
    <p className="text-sm text-muted-foreground">Nenhum módulo foi aberto por segurança.</p>
    <Button onClick={() => void account.refetch()}>Tentar novamente</Button>
  </div></AppShell>;
  const blocked = account.data && !account.data.hasAccess && !account.data.isPlatformAdmin && !ALWAYS_OPEN.some((p) => pathname.startsWith(p));
  const mod = moduleForPath(pathname);
  if (!blocked && mod && account.data && !account.data.isPlatformAdmin && account.data.modules[mod.key] === false) return <AppShell><ModuleOff label={mod.label} /></AppShell>;
  // Editor de peças abre em janela separada, sem o menu superior.
  if (pathname.startsWith("/pecas/editar")) return blocked ? <Blocked /> : <Outlet />;
  return <AppShell>{blocked ? <Blocked /> : <Outlet />}</AppShell>;
}

function Blocked() {
  const { data } = useAccount();
  if (!data) return null;
  const reason = data.organization.status !== "active"
    ? "A empresa foi bloqueada pela administração da plataforma."
    : data.effectiveStatus === "EXPIRED"
      ? "O período da assinatura terminou."
      : `Assinatura com situação: ${STATUS_LABEL[data.effectiveStatus]}.`;
  return (
    <div className="mx-auto mt-12 max-w-lg rounded-lg border border-border bg-card p-8 text-center">
      <Lock className="mx-auto mb-3 size-10 text-warning" />
      <h1 className="font-display text-2xl font-semibold">Assinatura necessária</h1>
      <p className="mt-2 text-sm text-muted-foreground">{reason}</p>
      <dl className="mt-4 grid grid-cols-2 gap-2 text-left text-sm">
        <dt className="text-muted-foreground">Empresa</dt><dd>{data.organization.name}</dd>
        <dt className="text-muted-foreground">Plano</dt><dd>{data.subscription?.plan?.name ?? "NÃO INFORMADO"}</dd>
        <dt className="text-muted-foreground">Situação</dt><dd>{STATUS_LABEL[data.effectiveStatus]}</dd>
      </dl>
      <p className="mt-4 text-xs text-muted-foreground">Seus dados continuam guardados e voltam assim que a assinatura for regularizada.</p>
      <Button asChild className="mt-5"><Link to="/assinatura">Regularizar assinatura</Link></Button>
    </div>
  );
}

function ModuleOff({ label }: { label: string }) {
  return (
    <div className="mx-auto mt-12 max-w-lg rounded-lg border border-border bg-card p-8 text-center">
      <Lock className="mx-auto mb-3 size-10 text-warning" />
      <h1 className="font-display text-2xl font-semibold">Módulo não disponível</h1>
      <p className="mt-2 text-sm text-muted-foreground">"{label}" não está incluído na contratação da sua empresa. Entre em contato para liberar.</p>
      <Button asChild className="mt-5"><Link to="/assinatura">Ver minha assinatura</Link></Button>
    </div>
  );
}
