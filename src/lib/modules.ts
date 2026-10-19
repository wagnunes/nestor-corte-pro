/** Módulos do sistema que o superadministrador pode ligar/desligar por empresa. */
export const MODULES = [
  { key: "nesting", label: "Nesting", routes: ["/nesting", "/chapas", "/plano-corte"] },
  { key: "stock", label: "Estoque de sobras", routes: ["/estoque", "/producao"] },
  { key: "textures", label: "Texturas", routes: ["/texturas"] },
  { key: "dxf", label: "Exportação DXF", routes: ["/dxf"] },
  { key: "cnc_export", label: "CNC / .TAP", routes: ["/cnc"] },
  { key: "labels", label: "Etiquetas", routes: ["/etiquetas"] },
  { key: "reports", label: "Relatórios", routes: ["/relatorios"] },
  { key: "budget", label: "Orçamento", routes: ["/orcamento"] },
  { key: "machines", label: "Cadastro de máquinas", routes: ["/maquinas"] },
  { key: "ambient_3d", label: "Ambiente 3D", routes: ["/ambiente-3d"] },
  { key: "pen_marking", label: "Marcação com caneta", routes: ["/marcacao-caneta"] },
] as const;

export type ModuleKey = (typeof MODULES)[number]["key"];

/** Empresa sobrepõe o plano; sem definição em nenhum dos dois, o módulo fica liberado. */
export function effectiveModules(planFeatures: unknown, orgFeatures: unknown): Record<string, boolean> {
  const p = (planFeatures ?? {}) as Record<string, boolean>;
  const o = (orgFeatures ?? {}) as Record<string, boolean>;
  return Object.fromEntries(MODULES.map((m) => [m.key, o[m.key] ?? p[m.key] ?? true]));
}

export function moduleForPath(pathname: string) {
  return MODULES.find((m) => m.routes.some((r) => pathname === r || pathname.startsWith(r + "/")));
}
