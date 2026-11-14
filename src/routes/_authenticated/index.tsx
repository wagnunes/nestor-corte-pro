import { createFileRoute, Link } from "@tanstack/react-router";
import { Play } from "lucide-react";
import { PageHeader } from "@/components/cnc/AppShell";
import { round } from "@/lib/cnc/geometry";
import { useCnc } from "@/lib/cnc/store";
import { ImportPanel } from "@/components/cnc/ImportPanel";
import { ProjetoPanel } from "@/components/cnc/ProjetoPanel";
import { Button } from "@/components/ui/button";
import { useAccount } from "@/lib/use-account";
import { OPERATOR_PLAN_CODE } from "@/lib/operator-plan";
import { Map, Tags, ScanBarcode } from "lucide-react";

export const Route = createFileRoute("/_authenticated/")({
  head: () => ({
    meta: [
        { title: "Painel principal — Nestor Corte Pro" },
      {
        name: "description",
        content:
          "Painel de produção CNC: peças processadas, chapas utilizadas, aproveitamento médio, erros pendentes e últimos arquivos importados.",
      },
        { property: "og:title", content: "Painel principal — Nestor Corte Pro" },
      {
        property: "og:description",
        content: "Painel de produção do plano de corte CNC: chapas, aproveitamento e validação.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dashboard,
});

function Dashboard() {
  const account=useAccount();
  const { pieces, nesting, validation, project } = useCnc();
  const isOperator=account.data?.subscription?.plan?.code===OPERATOR_PLAN_CODE && !account.data?.isPlatformAdmin;
  if(!account.data) return <p className="p-4 text-sm text-muted-foreground">Carregando permissões…</p>;
  if(isOperator) return (
    <div className="dashboard-page space-y-4">
      <PageHeader title="Painel do Operador"
        description="Funções essenciais de fábrica, conforme o plano contratado."/>
      <div className="grid gap-3 sm:grid-cols-3">
        {([
          {to:"/plano-corte",label:"Plano de corte",desc:"Consultar e imprimir planos",Icon:Map},
          {to:"/etiquetas",label:"Etiquetas",desc:"Consultar e imprimir etiquetas",Icon:Tags},
          {to:"/producao",label:"Bipar sobras",desc:"Registrar consumo de sobras",Icon:ScanBarcode},
        ] as const).filter(item=>{
          const moduleKey=item.to==="/plano-corte"?"cut_plan":item.to==="/etiquetas"?"labels":"stock_scan";
          return account.data?.modules[moduleKey]===true;
        }).map(({to,label,desc,Icon})=>(
          <Link to={to} key={to}
            className="flex min-h-32 flex-col justify-center gap-2 rounded-lg border border-border bg-card p-4 hover:border-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
            <Icon className="size-8 text-primary"/>
            <strong className="text-base">{label}</strong>
            <span className="text-sm text-muted-foreground">{desc}</span>
          </Link>
        ))}
      </div>
      <p className="rounded-md border border-border bg-card p-3 text-xs text-muted-foreground">
        Abra um projeto existente pelo botão Projetos na barra superior.
        Alteração de peças, geração de nesting e programação CNC são reservadas à administração.
      </p>
    </div>
  );
  const totalPieces = pieces.reduce((a, p) => a + p.quantity, 0);
  const totalOps = pieces.reduce((a, p) => a + p.operations.length, 0);

  return (
    <div className="dashboard-page">
      <PageHeader
        title="Painel principal"
        actions={
          <Button asChild><Link to="/nesting"><Play /> Gerar plano de corte</Link></Button>
        }
      />

      <ImportPanel />

      <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
        <Kpi label="Peças (instâncias)" value={String(totalPieces)} hint={`${pieces.length} códigos`} />
        <Kpi label="Operações CNC" value={String(totalOps)} hint="furos, rasgos, pockets, marcações" />
        <Kpi label="Chapas utilizadas" value={String(nesting?.sheets.length ?? 0)} hint={`${project.settings.sheet.width} × ${project.settings.sheet.height} mm (X × Y)`} />
        <Kpi
          label="Aproveitamento médio"
          value={nesting ? `${round(nesting.averageUtilization, 1)}%` : "—"}
          hint={nesting ? `desperdício ${round(100 - nesting.averageUtilization, 1)}%` : "sem nesting"}
        />
        <Kpi
          label="Erros pendentes"
          value={String(validation.counts.CRITICAL + validation.counts.ERROR)}
          hint={`${validation.counts.WARNING} avisos`}
          tone={validation.counts.CRITICAL ? "critical" : validation.counts.ERROR ? "error" : "ok"}
        />
      </div>

      <div className="mt-3">
        <ProjetoPanel />
      </div>
    </div>
  );
}

function Kpi({
  label,
  value,
  hint,
  tone = "ok",
}: {
  label: string;
  value: string;
  hint: string;
  tone?: "ok" | "error" | "critical";
}) {
  return (
    <div className="panel dashboard-kpi p-4">
      <p className="tech-label">{label}</p>
      <p
        className={`num mt-1 text-2xl font-semibold ${
          tone === "critical" ? "text-critical" : tone === "error" ? "text-error" : "text-foreground"
        }`}
      >
        {value}
      </p>
      <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}
