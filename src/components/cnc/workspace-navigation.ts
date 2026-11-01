import type { LucideIcon } from "lucide-react";
import {
  BarChart3, Box, Boxes, Calculator, Cog, Cpu, Factory, FileCode2,
  Gauge, Grid3x3, Home, Map as MapIcon, Package, Palette, Puzzle,
  ScanBarcode, Tags, Wrench,
} from "lucide-react";

export interface WorkspaceDestination {
  to: string;
  label: string;
  icon: LucideIcon;
}

/** Frequent workflow steps stay visible; every secondary module remains one click away. */
export const WORKSPACE_PRIMARY: WorkspaceDestination[] = [
  { to: "/", label: "Painel", icon: Home },
  { to: "/pecas", label: "Peças", icon: Puzzle },
  { to: "/nesting", label: "Nesting", icon: Grid3x3 },
  { to: "/plano-corte", label: "Plano", icon: MapIcon },
  { to: "/cnc", label: "CNC", icon: Cpu },
  { to: "/etiquetas", label: "Etiquetas", icon: Tags },
  { to: "/nestor-producao", label: "Produção", icon: Factory },
];

export const WORKSPACE_GROUPS: { label: string; items: WorkspaceDestination[] }[] = [
  {
    label: "Engenharia",
    items: [
      { to: "/operacoes", label: "Operações CNC", icon: Wrench },
      { to: "/ambiente-3d", label: "Ambiente 3D", icon: Box },
    ],
  },
  {
    label: "Chapas e materiais",
    items: [
      { to: "/chapas", label: "Chapas", icon: Boxes },
      { to: "/estoque", label: "Estoque de sobras", icon: Package },
      { to: "/producao", label: "Bipar sobra", icon: ScanBarcode },
      { to: "/texturas", label: "Texturas", icon: Palette },
    ],
  },
  {
    label: "Arquivos e análises",
    items: [
      { to: "/dxf", label: "Visualizador DXF", icon: FileCode2 },
      { to: "/relatorios", label: "Relatórios", icon: BarChart3 },
      { to: "/orcamento", label: "Orçamento", icon: Calculator },
    ],
  },
  {
    label: "Sistema",
    items: [
      { to: "/maquinas", label: "Máquinas", icon: Gauge },
      { to: "/configuracoes", label: "Configurações", icon: Cog },
    ],
  },
];

export const workspaceActive = (pathname: string, to: string) =>
  to === "/" ? pathname === "/" : pathname === to || pathname.startsWith(to + "/");
