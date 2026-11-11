import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowUpRight, BarChart3, Boxes, Cog, Cpu, Grid3x3,
  Layers3, Monitor, Play, Tags,
  type LucideIcon,
} from "lucide-react";
import { round } from "@/lib/cnc/geometry";
import { useCnc } from "@/lib/cnc/store";
import { HOME_SHORTCUTS } from "@/lib/home-dashboard";
import { ImportPanel } from "@/components/cnc/ImportPanel";
import { ProjetoPanel } from "@/components/cnc/ProjetoPanel";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/")({
  head: () => ({
    meta: [
      { title: "Painel inicial — Nestor Corte Pro" },
      {
        name: "description",
        content:
          "Painel industrial de acesso ao nesting, plano de corte, etiquetas e CNC, com indicadores reais do projeto.",
      },
      { property: "og:title", content: "Painel inicial — Nestor Corte Pro" },
      { property: "og:description", content: "Visão geral da produção CNC e módulos do Nestor Corte Pro." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dashboard,
});

const SHORTCUT_ICONS: Record<(typeof HOME_SHORTCUTS)[number]["id"], LucideIcon> = {
  nesting: Layers3,
  plano: Grid3x3,
  etiquetas: Tags,
  cnc: Cpu,
  ambiente: Monitor,
  relatorios: BarChart3,
  estoque: Boxes,
  config: Cog,
};

function Dashboard() {
  const { pieces, nesting, validation, project } = useCnc();
  const totalPieces = pieces.reduce((a, p) => a + p.quantity, 0);
  const totalOps = pieces.reduce((a, p) => a + p.operations.length, 0);
  const totalSheets = nesting?.sheets.length ?? 0;
  const pending = validation.counts.CRITICAL + validation.counts.ERROR;

  return (
    <div className="dashboard-page industry-dashboard">
      <section className="industry-hero" aria-labelledby="industry-home-title">
        <div>
          <p className="industry-eyebrow">Indústria 4.0 · Marcenaria CNC</p>
          <h1 id="industry-home-title" className="industry-hero-title">NESTOR CORTE PRO</h1>
          <p className="industry-hero-subtitle">Painel inicial</p>
        </div>
        <Button asChild className="industry-hero-cta">
          <Link to="/nesting"><Play className="size-4" /> Gerar plano de corte</Link>
        </Button>
      </section>

      <section aria-label="Acesso rápido aos módulos" className="industry-modules">
        <div className="industry-module-grid">
          {HOME_SHORTCUTS.map((item) => {
            const Icon = SHORTCUT_ICONS[item.id];
            return (
              <Link key={item.id} to={item.to}
                aria-label={`Abrir ${item.label}`}
                className="industry-module-card">
                <div className="industry-module-art" aria-hidden="true">
                  <span className="industry-module-outline" />
                  <Icon className="industry-module-icon" strokeWidth={2.4} />
                  <ArrowUpRight className="industry-module-arrow" strokeWidth={2.2} />
                </div>
                <div className="industry-module-caption">
                  <h2>{item.label}</h2>
                  <p>{item.description}</p>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      <div className="industry-statusbar" aria-label="Indicadores em tempo real do projeto">
        <span className="industry-status-label">Indústria 4.0</span>
        <span>Projeto <strong>{project.name}</strong></span>
        <span>Peças <strong>{totalPieces}</strong></span>
        <span>Chapas <strong>{totalSheets}</strong></span>
        <span className={pending ? "industry-status-pending" : "industry-status-clean"}>
          Pendências <strong>{pending}</strong>
        </span>
      </div>

      <section className="industry-workspace" aria-labelledby="industry-workspace-title">
        <div className="industry-workspace-title">
          <div>
            <p className="industry-workspace-eyebrow">Área operacional</p>
            <h2 id="industry-workspace-title">Projeto e importação</h2>
          </div>
          <p>As ferramentas e os dados de produção continuam disponíveis abaixo do painel.</p>
        </div>

        <ImportPanel />

        <div className="industry-kpi-grid">
          <Kpi label="Peças (instâncias)" value={String(totalPieces)} hint={`${pieces.length} códigos`} />
          <Kpi label="Operações CNC" value={String(totalOps)} hint="furos, rasgos, pockets, marcações" />
          <Kpi label="Chapas utilizadas" value={String(totalSheets)}
            hint={`${project.settings.sheet.width} × ${project.settings.sheet.height} mm (X × Y)`} />
          <Kpi label="Aproveitamento médio"
            value={nesting ? `${round(nesting.averageUtilization, 1)}%` : "—"}
            hint={nesting ? `desperdício ${round(100 - nesting.averageUtilization, 1)}%` : "sem nesting"} />
          <Kpi label="Erros pendentes" value={String(pending)}
            hint={`${validation.counts.WARNING} avisos`}
            tone={validation.counts.CRITICAL ? "critical" : validation.counts.ERROR ? "error" : "ok"} />
        </div>

        <div className="industry-project-panel">
          <ProjetoPanel />
        </div>
      </section>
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
