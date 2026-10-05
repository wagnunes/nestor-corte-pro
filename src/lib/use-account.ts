import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getMyAccount } from "@/lib/saas.functions";

export function useAccount() {
  const fn = useServerFn(getMyAccount);
  return useQuery({ queryKey: ["account"], queryFn: () => fn(), staleTime: 60_000 });
}

export const STATUS_LABEL: Record<string, string> = {
  TRIAL: "Período de teste",
  ACTIVE: "Ativa",
  PAST_DUE: "Pagamento pendente",
  CANCELED: "Cancelada",
  EXPIRED: "Expirada",
  SUSPENDED: "Suspensa",
};
export const ROLE_LABEL: Record<string, string> = { admin: "Administrador", user: "Usuário", viewer: "Visualizador" };
export const fmtDate = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString("pt-BR") : "NÃO INFORMADO");
export const fmtMoney = (v: number | string | null | undefined) =>
  v === null || v === undefined ? "A definir" : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
