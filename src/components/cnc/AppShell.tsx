import { Link, useRouterState } from "@tanstack/react-router";
import { AlertTriangle, ChevronDown, Moon, Sun } from "lucide-react";
import type { ReactNode } from "react";
import { useCnc } from "@/lib/cnc/store";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CloudProjects } from "./CloudProjects";
import { useMachineProfileSync } from "@/lib/cnc/cnc/use-profile-sync";
import nestorLogo from "@/assets/nestor-logo-horizontal.svg.asset.json";
import nestorSymbol from "@/assets/nestor-simbolo.svg.asset.json";
import { WORKSPACE_PRIMARY, WORKSPACE_GROUPS, workspaceActive } from "./workspace-navigation";

export function AppShell({ children }: { children: ReactNode }) {
  const { nestingStale, project, pieces, nesting } = useCnc();
  const { theme, toggleTheme } = useTheme();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  useMachineProfileSync();

  const extraActive = WORKSPACE_GROUPS.some((group) =>
    group.items.some((item) => workspaceActive(pathname, item.to)));

  return (
    <div className="app-workbench flex min-h-screen flex-col bg-background">
      <header className="app-header sticky top-0 z-40 border-b border-border bg-header text-header-foreground">
        <div className="flex min-h-[56px] items-center gap-3 border-b border-border/70 px-3 sm:px-5">
          <Link to="/" className="brand-link flex shrink-0 items-center" aria-label="Nestor Corte Pro — painel principal">
            <img src={nestorSymbol.url} alt="" className="h-8 w-8 sm:hidden" />
            <img src={nestorLogo.url} alt="" className="hidden h-10 w-auto sm:block" />
          </Link>
          <div className="h-7 w-px shrink-0 bg-border" aria-hidden="true" />
          <div className="min-w-0 flex-1 sm:flex-none sm:max-w-[300px]">
            <p className="tech-label text-[9px]">WORKSPACE DE PRODUÇÃO</p>
            <p className="truncate font-display text-sm font-semibold text-header-foreground" title={project.name}>{project.name}</p>
          </div>
          <LotStepper pieces={pieces.length} sheets={nesting?.sheets.length ?? 0} nestingOk={!!nesting && !nestingStale} />
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <span className="tech-label hidden max-w-[170px] truncate 2xl:block" title={project.client}>{project.client} · V{project.version}</span>
            {nestingStale && <span className="flex items-center gap-1 rounded-md border border-warning/40 bg-warning/10 px-2 py-1 text-[10px] font-semibold text-warning" role="status"><AlertTriangle className="size-3.5" /> DESATUALIZADO</span>}
            <CloudProjects />
            <Button variant="outline" size="sm" onClick={toggleTheme}
              title={theme === "dark" ? "Mudar para tema claro" : "Mudar para tema escuro"}
              aria-label="Alternar tema claro/escuro" className="size-8 px-0">
              {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </Button>
          </div>
        </div>
        <nav className="workspace-module-nav flex min-h-[44px] items-center gap-2 border-b-2 border-nestor-green/80 px-2 sm:px-4" aria-label="Módulos do Nestor Corte Pro">
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-1 [scrollbar-width:thin]">
            {WORKSPACE_PRIMARY.map(({ to, label, icon: Icon }) => {
              const active = workspaceActive(pathname, to);
              return (
                <Link key={to} to={to} aria-current={active ? "page" : undefined}
                  className={cn("workspace-nav-link flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-medium transition-colors sm:px-3",
                    active && "workspace-nav-link-active")}>
                  <Icon className="size-4 shrink-0" strokeWidth={1.9} aria-hidden="true" />
                  <span>{label}</span>
                </Link>
              );
            })}
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label="Abrir todos os módulos"
                className={cn("workspace-nav-link flex shrink-0 items-center gap-1.5 rounded-md border border-border/70 px-3 py-2 text-xs font-semibold",
                  extraActive && "workspace-nav-link-active")} >
                Módulos <ChevronDown className="size-3.5" aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={6} className="w-64">
              {WORKSPACE_GROUPS.map((group, index) => (
                <div key={group.label}>
                  {index > 0 && <DropdownMenuSeparator />}
                  <DropdownMenuLabel className="text-[10px] uppercase tracking-widest text-muted-foreground">{group.label}</DropdownMenuLabel>
                  {group.items.map(({ to, label, icon: Icon }) => (
                    <DropdownMenuItem asChild key={to}>
                      <Link to={to} aria-current={workspaceActive(pathname, to) ? "page" : undefined}
                        className={cn("flex cursor-pointer items-center gap-2", workspaceActive(pathname, to) && "bg-primary/10 font-semibold text-primary")}>
                        <Icon className="size-4" aria-hidden="true" /> {label}
                      </Link>
                    </DropdownMenuItem>
                  ))}
                </div>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </nav>
      </header>
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <main className="min-w-0 flex-1 p-3 lg:p-4">{children}</main>
        </div>
      </div>
    </div>
  );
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

/** Etapas do lote: Peças → Nesting → Etiquetas → CNC, cada uma liberada pela anterior. */
function LotStepper({ pieces, sheets, nestingOk }: { pieces: number; sheets: number; nestingOk: boolean }) {
  const steps: { to: string; label: string; detail: string; done: boolean; ready: boolean }[] = [
    { to: "/pecas", label: "Peças", detail: pieces ? `${pieces} peça(s)` : "Importe o lote", done: pieces > 0, ready: true },
    { to: "/nesting", label: "Nesting", detail: nestingOk ? `${sheets} chapa(s)` : pieces ? "Gerar plano" : "Aguardando", done: nestingOk, ready: pieces > 0 },
    { to: "/etiquetas", label: "Etiquetas", detail: nestingOk ? "Prontas" : "Aguardando", done: nestingOk, ready: nestingOk },
    { to: "/cnc", label: "CNC .TAP", detail: nestingOk ? "Conferir e exportar" : "Aguardando", done: false, ready: nestingOk },
  ];
  return (
    <ol className="ml-2 hidden items-center gap-1 2xl:flex" aria-label="Etapas do lote">
      {steps.map((st, i) => (
        <li key={st.to} className="flex items-center gap-1">
          {i > 0 && <span className={cn("h-px w-4", steps[i - 1]!.done ? "bg-success" : "bg-border")} aria-hidden="true" />}
          <Link to={st.to} className={cn("flex items-center gap-1.5 rounded border px-2 py-1 text-xs transition-colors hover:bg-secondary", st.done ? "border-success/40 text-success" : st.ready ? "border-primary/40 text-primary" : "border-border text-muted-foreground")}>
            <span className={cn("flex size-4 items-center justify-center rounded-full text-[10px] font-bold", st.done ? "bg-success text-background" : st.ready ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>{st.done ? "✓" : i + 1}</span>
            <span className="font-semibold">{st.label}</span>
            <span className="hidden text-[10px] opacity-80 2xl:inline">{st.detail}</span>
          </Link>
        </li>
      ))}
    </ol>
  );
}
