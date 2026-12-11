/** Módulos do sistema que o superadministrador pode ligar/desligar por empresa. */
export const MODULES = [
  { key: "parts", label: "Cadastro e edição de peças", routes: ["/pecas"] },
  // Chave legada preservada para não alterar planos/empresas; a página foi removida.
  { key: "operations", label: "Edição de usinagens", routes: [] },
  { key: "nesting", label: "Nesting e chapas", routes: ["/nesting", "/chapas", "/seccionadora"] },
  { key: "cut_plan", label: "Consulta do plano de corte", routes: ["/plano-corte"] },
  { key: "stock", label: "Gestão do estoque de sobras", routes: ["/estoque"] },
  { key: "stock_scan", label: "Bipagem de sobras", routes: ["/producao"] },
  { key: "production", label: "Nestor Produção", routes: ["/nestor-producao"] },
  { key: "textures", label: "Texturas", routes: ["/texturas"] },
  { key: "dxf", label: "Exportação DXF", routes: ["/dxf"] },
  { key: "cnc_export", label: "CNC / .TAP", routes: ["/cnc"] },
  { key: "labels", label: "Etiquetas", routes: ["/etiquetas"] },
  { key: "reports", label: "Relatórios", routes: ["/relatorios"] },
  { key: "budget", label: "Orçamento", routes: ["/orcamento"] },
  { key: "machines", label: "Cadastro de máquinas", routes: ["/maquinas"] },
  { key: "ambient_3d", label: "Ambiente 3D", routes: ["/ambiente-3d"] },
  { key: "technical_detailing", label: "Detalhamento técnico", routes: ["/detalhamento-tecnico"] },
  { key: "pen_marking", label: "Marcação com caneta", routes: ["/marcacao-caneta"] },
  { key: "settings", label: "Configurações técnicas", routes: ["/configuracoes"] },
  { key: "company", label: "Administração da empresa", routes: ["/empresa"] },
] as const;

export type ModuleKey = (typeof MODULES)[number]["key"];

/** Planos antigos continuam com fallback liberado para módulos não listados.
 * O Plano Operador é fail-closed: somente recursos explicitamente liberados
 * no plano ficam disponíveis. Exceções da empresa podem BLOQUEAR, não ampliar.
 * Esta função orienta interface e navegação; não substitui segurança no banco.
 */
export function effectiveModules(planFeatures: unknown, orgFeatures: unknown, planCode?: string | null): Record<string, boolean> {
  const p = (planFeatures ?? {}) as Record<string, boolean>;
  const o = (orgFeatures ?? {}) as Record<string, boolean>;
  if (planCode === "operador") {
    return Object.fromEntries(MODULES.map((m) => [m.key, (["cut_plan", "labels", "stock_scan"] as string[]).includes(m.key) && p[m.key] === true && o[m.key] !== false]));
  }
  return Object.fromEntries(MODULES.map((m) => [m.key, o[m.key] ?? p[m.key] ?? true]));
}

export function moduleForPath(pathname: string) {
  return MODULES.find((m) => m.routes.some((r) => pathname === r || pathname.startsWith(r + "/")));
}
