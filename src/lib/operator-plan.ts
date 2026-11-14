/** Plano Operador — perfil de módulos BÁSICOS por assinatura da empresa.
 * A criação é iniciada manualmente pelo superadministrador no painel,
 * nunca muda assinaturas existentes e não define preço por conta própria.
 */
import { MODULES } from "./modules";

export const OPERATOR_PLAN_CODE = "operador" as const;
export const OPERATOR_PLAN_NAME = "Plano Operador" as const;
export const OPERATOR_ALLOWED_MODULES = ["cut_plan", "labels", "stock_scan"] as const;

export const OPERATOR_PLAN_FEATURES: Record<string, boolean> = Object.fromEntries(
  MODULES.map((m) => [m.key, (OPERATOR_ALLOWED_MODULES as readonly string[]).includes(m.key)]),
);

export const OPERATOR_PLAN_DEFAULTS = {
  code: OPERATOR_PLAN_CODE,
  name: OPERATOR_PLAN_NAME,
  description: "Operação básica: consultar e imprimir plano de corte, imprimir etiquetas e bipar sobras. Edição, nesting, CNC e administração desativados.",
  monthly_price: null,
  yearly_price: null,
  limits: {},
  features: OPERATOR_PLAN_FEATURES,
  status: "active",
  sort_order: 4,
} as const;
