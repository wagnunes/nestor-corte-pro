/**
 * Camada de gateway de pagamento — desacoplada da lógica do app.
 * Nenhum provedor está ativo ainda. Para conectar Stripe/Mercado Pago:
 * implemente `PaymentGateway`, registre em `getGateway()` e configure o
 * segredo de assinatura do webhook no servidor.
 */
export type GatewayEventType =
  | "payment.approved"
  | "payment.refused"
  | "subscription.created"
  | "subscription.renewed"
  | "subscription.canceled"
  | "subscription.past_due";

export interface NormalizedGatewayEvent {
  id: string;
  type: GatewayEventType;
  gatewaySubscriptionId?: string;
  gatewayCustomerId?: string;
  organizationId?: string;
  amount?: number;
  currency?: string;
  periodEnd?: string | null;
  raw: unknown;
}

export interface PaymentGateway {
  name: string;
  /** Verifica a assinatura do provedor e normaliza o evento; lança erro se inválido. */
  parseWebhook(request: Request, body: string): Promise<NormalizedGatewayEvent>;
}

export function getGateway(_name: string): PaymentGateway | null {
  return null;
}
