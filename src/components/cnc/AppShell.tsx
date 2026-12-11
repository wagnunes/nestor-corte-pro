import { Link, useRouterState } from "@tanstack/react-router";
import {
  Box,
  AlertTriangle,
  BarChart3,
  Boxes,
  Calculator,
  Cog,
  Cpu,
  FileCode2,
  DraftingCompass,
  Factory,
  Gauge,
  Grid3x3,
  Map as MapIcon,
  Moon,
  Package,
  Palette,
  Puzzle,
  ScrollText,
  ScanBarcode,
  Sun,
  Tags,
  Home,
} from "lucide-react";
import type { ReactNode } from "react";
import { useCnc } from "@/lib/cnc/store";
import { useAccount } from "@/lib/use-account";
import { moduleForPath } from "@/lib/modules";
import { OPERATOR_PLAN_CODE } from "@/lib/operator-plan";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { CloudProjects } from "./CloudProjects";
import { useMachineProfileSync } from "@/lib/cnc/cnc/use-profile-sync";
import nestorLogo from "@/assets/nestor-logo-horizontal.svg.asset.json";
import nestorSymbol from "@/assets/nestor-simbolo.svg.asset.json";

const NAV: { to: string; label: string; icon: typeof Gauge }[] = [
  { to: "/", label: "Dashboard", icon: Gauge },
  { to: "/pecas", label: "Peças", icon: Puzzle },
  { to: "/detalhamento-tecnico", label: "Detalhamento técnico", icon: DraftingCompass },
  { to: "/nesting", label: "Nesting", icon: Grid3x3 },
  { to: "/seccionadora", label: "Seccionadora", icon: Factory },
  { to: "/plano-corte", label: "Plano de corte", icon: MapIcon },
  { to: "/estoque", label: "Estoque", icon: Package },
  { to: "/producao", label: "Baixa de sobras", icon: ScanBarcode },
  { to: "/nestor-producao", label: "Nestor Produção", icon: Factory },
  { to: "/texturas", label: "Texturas", icon: Palette },
  { to: "/maquinas", label: "Máquinas", icon: Gauge },
  { to: "/dxf", label: "Visualizador DXF", icon: FileCode2 },
  { to: "/cnc", label: "Exportar para CNC", icon: Cpu },
  { to: "/relatorios", label: "Relatórios", icon: ScrollText },
];

export function AppShell({ children }: { children: ReactNode }) {
  const { nestingStale, project } = useCnc();
  const { theme, toggleTheme } = useTheme();
  const account=useAccount();
  const operator=account.data?.subscription?.plan?.code===OPERATOR_PLAN_CODE&&!account.data?.isPlatformAdmin;
  const canOpen=(path:string)=>{
    if(!account.data)return path==="/";
    if(account.data.isPlatformAdmin)return true;
    const mod=moduleForPath(path);
    return !mod||account.data.modules[mod.key]!==false;
  };
  useMachineProfileSync();

  return (
    <div className="app-workbench flex min-h-screen flex-col bg-background">
      <header className="app-header sticky top-0 z-40 border-b border-border bg-header text-header-foreground shadow-sm">
        <div className="flex min-h-16 items-center gap-4 border-b border-border px-3 sm:px-5">
          <Link to="/" className="brand-link flex shrink-0 items-center" aria-label="Nestor Corte Pro — painel principal">
            <img src={nestorSymbol.url} alt="" className="h-9 w-9 sm:hidden" />
            <img src={nestorLogo.url} alt="" className="hidden h-14 w-auto sm:block" />
          </Link>
          <div className="h-7 w-px shrink-0 bg-border" aria-hidden="true" />
          <div className="min-w-0">
            <p className="tech-label text-[10px]">PRODUÇÃO CNC</p>
            <p className="truncate font-display text-sm font-semibold text-header-foreground">{project.name}</p>
          </div>
          <span className="tech-label ml-auto hidden shrink-0 lg:block">{project.client} · V{project.version} · 1:1 MM</span>
        </div>
        <div className="ribbon-surface flex min-h-28 items-stretch gap-2 overflow-x-auto px-3 py-2 xl:justify-between">
          {account.data&&(operator ? (
            <RibbonGroup label="Operador">
              <RibbonLink to="/" label="Início" icon={Home} accent="cyan"/>
              {canOpen("/plano-corte")&&<RibbonLink to="/plano-corte" label="Plano de corte" icon={MapIcon} accent="green"/>}
              {canOpen("/etiquetas")&&<RibbonLink to="/etiquetas" label="Etiquetas" icon={Tags} accent="cyan"/>}
              {canOpen("/producao")&&<RibbonLink to="/producao" label="Bipar sobras" icon={ScanBarcode} accent="green"/>}
            </RibbonGroup>
          ) : (
            <>
          <RibbonGroup label="Indício"><RibbonLink to="/" label="Indício" icon={Home} accent="green" /></RibbonGroup>
          <RibbonGroup label="Preparação"><RibbonLink to="/pecas" label="Peças" icon={Puzzle} accent="cyan" /><RibbonLink to="/ambiente-3d" label="Ambiente 3D" icon={Box} accent="cyan" /><RibbonLink to="/detalhamento-tecnico" label="Detalhamento técnico" icon={DraftingCompass} accent="cyan" /></RibbonGroup>
          <RibbonGroup label="Produção"><RibbonLink to="/nesting" label="Gerar nesting" icon={Grid3x3} accent="green" emphasis /><RibbonLink to="/seccionadora" label="Seccionadora" icon={Factory} accent="cyan" /><RibbonLink to="/chapas" label="Chapas" icon={Boxes} accent="cyan" /><RibbonLink to="/estoque" label="Estoque" icon={Package} accent="cyan" /><RibbonLink to="/producao" label="Bipar sobra" icon={ScanBarcode} accent="green" /><RibbonLink to="/nestor-producao" label="Nestor Produção" icon={Factory} accent="cyan" /><RibbonLink to="/texturas" label="Texturas" icon={Palette} accent="cyan" /><RibbonLink to="/plano-corte" label="Plano" icon={MapIcon} accent="green" /></RibbonGroup>
          <RibbonGroup label="Saída"><RibbonLink to="/dxf" label="DXF" icon={FileCode2} accent="green" /><RibbonLink to="/cnc" label="CNC .TAP" icon={Cpu} accent="green" /><RibbonLink to="/etiquetas" label="Etiquetas" icon={Tags} accent="cyan" /><RibbonLink to="/relatorios" label="Relatórios" icon={BarChart3} accent="cyan" /><RibbonLink to="/orcamento" label="Orçamento" icon={Calculator} accent="green" /></RibbonGroup>
          <RibbonGroup label="Sistema"><RibbonLink to="/maquinas" label="Máquinas" icon={Gauge} accent="cyan" /><RibbonLink to="/configuracoes" label="Configurações" icon={Cog} accent="green" /></RibbonGroup>
            </>
          ))}
          <div className="flex shrink-0 items-center gap-1.5 self-start pt-1 text-xs">
            {nestingStale && <span className="flex items-center gap-1 rounded border border-warning/40 bg-warning/10 px-2 py-1 font-medium text-warning"><AlertTriangle className="size-3.5" /> DESATUALIZADO</span>}
            <CloudProjects />
            <Button variant="outline" size="sm" onClick={toggleTheme} title={theme === "dark" ? "Mudar para tema claro" : "Mudar para tema escuro"} aria-label="Alternar tema claro/escuro" className="size-8 px-0">{theme === "dark" ? <Sun /> : <Moon />}</Button>
          </div>
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <nav className="flex gap-1 overflow-x-auto border-b border-border bg-sidebar px-2 py-1.5 lg:hidden">
          {NAV.filter(link=>canOpen(link.to)).filter(link=>!operator||["/","/plano-corte","/etiquetas","/producao"].includes(link.to)).map(({ to, label }) => (
            <Link
              key={to}
              to={to}
              className="whitespace-nowrap rounded px-2 py-1 text-xs text-sidebar-foreground/80 hover:bg-sidebar-accent data-[status=active]:bg-primary/10 data-[status=active]:font-semibold data-[status=active]:text-primary"
            >
              {label}
            </Link>
          ))}
        </nav>
        <main className="min-w-0 flex-1 p-3 lg:p-4">{children}</main>
      </div>
      </div>
    </div>
  );
}

function RibbonGroup({ label, children }: { label: string; children: ReactNode }) {
  return <section className="flex shrink-0 flex-col border-r border-border/80 pr-2"><div className="flex flex-1 items-start justify-around gap-0.5">{children}</div><p className="mb-0.5 text-center text-[9px] font-bold uppercase text-muted-foreground">{label}</p></section>;
}

function RibbonLink({ to, label, icon: Icon, accent = "cyan", emphasis = false }: { to: string; label: string; icon: typeof Gauge; accent?: "green" | "cyan" | "red"; emphasis?: boolean }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const active = to === "/" ? pathname === "/" : pathname.startsWith(to);
  return <Link to={to} aria-current={active ? "page" : undefined} className={cn("ribbon-action group flex min-w-[4.75rem] flex-col items-center justify-start gap-1 rounded-sm border border-transparent px-1.5 py-1 text-xs font-medium text-foreground", active && "ribbon-action-active", emphasis && !active && "font-semibold")}>
    <span className={cn("ribbon-glyph industry-ribbon-icon relative grid size-11 place-items-center", `ribbon-accent-${accent}`)} aria-hidden="true">
      <span className="ribbon-glyph-plate" />
      <Icon className="relative z-10 size-7" strokeWidth={2.25} />
      <span className="ribbon-glyph-marker" />
    </span>
    <span className="whitespace-nowrap leading-tight">{label}</span>
  </Link>;
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="workbench-page-header mb-3 flex flex-wrap items-end justify-between gap-2">
      <div>
        <h1 className="font-display text-xl font-semibold">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

