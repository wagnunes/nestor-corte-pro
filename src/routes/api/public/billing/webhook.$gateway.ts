import { createFileRoute } from "@tanstack/react-router";
import { getGateway, type NormalizedGatewayEvent } from "@/lib/billing/gateway";

const STATUS_BY_EVENT: Record<NormalizedGatewayEvent["type"], string | null> = {
  "payment.approved": "ACTIVE",
  "payment.refused": "PAST_DUE",
  "subscription.created": "ACTIVE",
  "subscription.renewed": "ACTIVE",
  "subscription.canceled": "CANCELED",
  "subscription.past_due": "PAST_DUE",
};

export const Route = createFileRoute("/api/public/billing/webhook/$gateway")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const gateway = getGateway(params.gateway);
        if (!gateway) return new Response("Gateway não configurado", { status: 501 });
        const body = await request.text();
        let ev: NormalizedGatewayEvent;
        try {
          ev = await gateway.parseWebhook(request, body);
        } catch {
          return new Response("Assinatura inválida", { status: 401 });
        }
        const { supabaseAdmin: a } = await import("@/integrations/supabase/client.server");
        const { error: dup } = await a.from("gateway_events").insert({ gateway: gateway.name, event_id: ev.id, event_type: ev.type, payload: ev.raw as never });
        if (dup) return new Response("ok"); // já processado (idempotência)
        const status = STATUS_BY_EVENT[ev.type];
        let q = a.from("subscriptions").update({ ...(status ? { status: status as never } : {}), ...(ev.periodEnd !== undefined ? { current_period_end: ev.periodEnd, expires_at: ev.periodEnd } : {}), gateway: gateway.name });
        q = ev.gatewaySubscriptionId ? q.eq("gateway_subscription_id", ev.gatewaySubscriptionId) : q.eq("organization_id", ev.organizationId ?? "00000000-0000-0000-0000-000000000000");
        await q;
        await a.from("gateway_events").update({ processed_at: new Date().toISOString() }).eq("gateway", gateway.name).eq("event_id", ev.id);
        return new Response("ok");
      },
    },
  },
});
