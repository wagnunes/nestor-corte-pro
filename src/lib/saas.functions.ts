import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {OPERATOR_PLAN_DEFAULTS,OPERATOR_PLAN_CODE} from "./operator-plan";

export type OrgRole = "admin" | "user" | "viewer";
export type SubStatus = "TRIAL" | "ACTIVE" | "PAST_DUE" | "CANCELED" | "EXPIRED" | "SUSPENDED";

async function admin() {
  return (await import("@/integrations/supabase/client.server")).supabaseAdmin;
}

async function audit(userId: string, orgId: string | null, action: string, details: Record<string, unknown> = {}) {
  const a = await admin();
  await a.from("audit_logs").insert({ user_id: userId, organization_id: orgId, action, details: details as never });
}

/** Conta do usuário: garante empresa (cadastro novo → teste) e devolve papel, plano e acesso. */
export const getMyAccount = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { data: orgId, error } = await supabase.rpc("ensure_my_org");
    if (error || !orgId) throw new Error("Não foi possível carregar a empresa.");
    const [org, member, sub, eff, access, superAdmin, profile, members] = await Promise.all([
      supabase.from("organizations").select("*").eq("id", orgId).single(),
      supabase.from("organization_members").select("role").eq("user_id", userId).single(),
      supabase.from("subscriptions").select("*, plan:plans(*)").eq("organization_id", orgId).maybeSingle(),
      supabase.rpc("effective_subscription_status", { _org: orgId }),
      supabase.rpc("org_has_access", { _org: orgId }),
      supabase.rpc("is_platform_admin"),
      supabase.from("profiles").select("*").eq("user_id", userId).maybeSingle(),
      supabase.from("organization_members").select("id", { count: "exact", head: true }).eq("organization_id", orgId),
    ]);
    const [machines, machineLimit] = await Promise.all([
      supabase.from("machine_brands").select("id", { count: "exact", head: true }).eq("organization_id", orgId),
      supabase.rpc("org_limit", { _org: orgId, _key: "max_machines" }),
    ]);
    const { effectiveModules } = await import("@/lib/modules");
    const plan = (sub.data as { plan?: { features?: unknown; code?: string } } | null)?.plan;
    return {
      userId,
      email: (context.claims as { email?: string }).email ?? null,
      profile: profile.data,
      organization: org.data!,
      role: (member.data?.role ?? "viewer") as OrgRole,
      subscription: sub.data,
      effectiveStatus: (eff.data ?? "EXPIRED") as SubStatus,
      hasAccess: Boolean(access.data),
      isPlatformAdmin: Boolean(superAdmin.data),
      memberCount: members.count ?? 0,
      machineCount: machines.count ?? 0,
      machineLimit: (machineLimit.data as number | null) ?? null,
      modules: effectiveModules(plan?.features, (org.data as { features?: unknown } | null)?.features, plan?.code),
    };
  });

export const logEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ action: z.enum(["login", "logout"]) }).parse(d))
  .handler(async ({ data, context }) => {
    await context.supabase.rpc("log_event", { _action: data.action });
    return { ok: true };
  });

export const updateProfileName = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ name: z.string().trim().max(120) }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("profiles").update({ name: data.name || null }).eq("user_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

const orgSchema = z.object({
  name: z.string().trim().min(1).max(160),
  document: z.string().trim().max(40).nullable(),
  email: z.string().trim().max(160).nullable(),
  phone: z.string().trim().max(40).nullable(),
});

export const updateOrganization = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => orgSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: orgId } = await supabase.rpc("user_org_id");
    // RLS: só admin da empresa consegue atualizar; colunas restritas por GRANT.
    const { data: rows, error } = await supabase.from("organizations").update(data).eq("id", orgId!).select("id");
    if (error) throw new Error(error.message);
    if (!rows?.length) throw new Error("Acesso negado.");
    await audit(userId, orgId, "organization.updated", data);
    return { ok: true };
  });

async function requireOrgAdmin(ctx: { supabase: any; userId: string }) {
  const { data: orgId } = await ctx.supabase.rpc("user_org_id");
  const { data: ok } = await ctx.supabase.rpc("has_org_role", { _org: orgId, _roles: ["admin"] });
  if (!orgId || !ok) throw new Error("Acesso negado.");
  return orgId as string;
}

export const listMembers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: orgId } = await context.supabase.rpc("user_org_id");
    const [m, p] = await Promise.all([
      context.supabase.from("organization_members").select("id, user_id, role, created_at").eq("organization_id", orgId!),
      context.supabase.from("profiles").select("user_id, name, email, status").eq("organization_id", orgId!),
    ]);
    return (m.data ?? []).map((x) => ({ ...x, profile: p.data?.find((y) => y.user_id === x.user_id) ?? null }));
  });

export const addMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ email: z.string().trim().email(), role: z.enum(["admin", "user", "viewer"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const orgId = await requireOrgAdmin(context);
    const { data: within } = await context.supabase.rpc("org_within_limit", { _org: orgId, _key: "max_users" });
    if (!within) throw new Error("Seu plano atingiu o limite permitido. Faça upgrade para continuar.");
    const a = await admin();
    const { data: list } = await a.auth.admin.listUsers({ perPage: 1000 });
    const user = list?.users.find((u) => u.email?.toLowerCase() === data.email.toLowerCase());
    if (!user) throw new Error("Nenhuma conta com esse e-mail. Peça para a pessoa criar a conta primeiro.");
    const { data: existing } = await a.from("organization_members").select("organization_id").eq("user_id", user.id).maybeSingle();
    if (existing) {
      const { count } = await a.from("projects").select("id", { count: "exact", head: true }).eq("organization_id", existing.organization_id);
      const { count: mates } = await a.from("organization_members").select("id", { count: "exact", head: true }).eq("organization_id", existing.organization_id);
      if (existing.organization_id === orgId) throw new Error("Essa pessoa já faz parte da empresa.");
      if ((count ?? 0) > 0 || (mates ?? 0) > 1) throw new Error("Essa conta já pertence a outra empresa com dados.");
      await a.from("organization_members").delete().eq("user_id", user.id);
    }
    await a.from("organization_members").insert({ organization_id: orgId, user_id: user.id, role: data.role });
    await a.from("profiles").upsert({ user_id: user.id, organization_id: orgId, email: user.email ?? null });
    await audit(context.userId, orgId, "member.added", { email: data.email, role: data.role });
    return { ok: true };
  });

export const changeMemberRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ userId: z.string().uuid(), role: z.enum(["admin", "user", "viewer"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const orgId = await requireOrgAdmin(context);
    if (data.userId === context.userId) throw new Error("Você não pode alterar o próprio nível de acesso.");
    const a = await admin();
    const { data: rows } = await a.from("organization_members").update({ role: data.role }).eq("user_id", data.userId).eq("organization_id", orgId).select("id");
    if (!rows?.length) throw new Error("Usuário não encontrado na empresa.");
    await audit(context.userId, orgId, "member.role_changed", data);
    return { ok: true };
  });

export const removeMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ userId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const orgId = await requireOrgAdmin(context);
    if (data.userId === context.userId) throw new Error("Você não pode remover a si mesmo.");
    const a = await admin();
    await a.from("organization_members").delete().eq("user_id", data.userId).eq("organization_id", orgId);
    await audit(context.userId, orgId, "member.removed", data);
    return { ok: true };
  });

export const listPlans = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase.from("plans").select("*").order("sort_order");
    return data ?? [];
  });

// ---------------- Super administrador ----------------
async function requirePlatformAdmin(ctx: { supabase: any }) {
  const { data } = await ctx.supabase.rpc("is_platform_admin");
  if (!data) throw new Error("Acesso negado.");
}

export const platformDashboard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requirePlatformAdmin(context);
    const s = context.supabase;
    const [orgs, subs, members, plans, settings] = await Promise.all([
      s.from("organizations").select("*").order("created_at", { ascending: false }),
      s.from("subscriptions").select("*"),
      s.from("organization_members").select("organization_id"),
      s.from("plans").select("*").order("sort_order"),
      s.from("platform_settings").select("*").eq("id", 1).single(),
    ]);
    const now = Date.now();
    const eff = (sub: { status: SubStatus; expires_at: string | null } | undefined): SubStatus => {
      if (!sub) return "EXPIRED";
      if (["TRIAL", "ACTIVE", "PAST_DUE", "CANCELED"].includes(sub.status) && sub.expires_at && Date.parse(sub.expires_at) < now) return "EXPIRED";
      return sub.status;
    };
    const rows = (orgs.data ?? []).map((o) => {
      const sub = subs.data?.find((x) => x.organization_id === o.id);
      return {
        ...o,
        subscription: sub ?? null,
        effectiveStatus: eff(sub),
        planName: plans.data?.find((p) => p.id === (sub?.plan_id ?? o.plan_id))?.name ?? null,
        users: members.data?.filter((m) => m.organization_id === o.id).length ?? 0,
      };
    });
    const mrr = rows.reduce((acc, r) => {
      if (r.effectiveStatus !== "ACTIVE") return acc;
      const p = plans.data?.find((x) => x.id === r.subscription?.plan_id);
      return acc + (p?.monthly_price ? Number(p.monthly_price) : 0);
    }, 0);
    return {
      stats: {
        organizations: rows.length,
        activeOrgs: rows.filter((r) => r.status === "active").length,
        trial: rows.filter((r) => r.effectiveStatus === "TRIAL").length,
        activeSubs: rows.filter((r) => r.effectiveStatus === "ACTIVE").length,
        expiredSubs: rows.filter((r) => r.effectiveStatus === "EXPIRED").length,
        users: members.data?.length ?? 0,
        mrr,
      },
      organizations: rows,
      plans: plans.data ?? [],
      settings: settings.data,
    };
  });

export const platformUpdateOrg = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({
      organizationId: z.string().uuid(),
      orgStatus: z.enum(["active", "blocked"]).optional(),
      planId: z.string().uuid().nullable().optional(),
      subStatus: z.enum(["TRIAL", "ACTIVE", "PAST_DUE", "CANCELED", "EXPIRED", "SUSPENDED"]).optional(),
      expiresAt: z.string().nullable().optional(),
      features: z.record(z.string(), z.boolean()).optional(),
      limits: z.record(z.string(), z.number().int().nonnegative()).optional(),
      pix: z.object({ key: z.string().trim().max(120), name: z.string().trim().max(60), city: z.string().trim().max(40) }).optional(),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requirePlatformAdmin(context);
    const a = await admin();
    if (data.orgStatus) await a.from("organizations").update({ status: data.orgStatus }).eq("id", data.organizationId);
    if (data.features || data.limits || data.pix) {
      const patch: Record<string, unknown> = {};
      if (data.features) patch["features"] = data.features;
      if (data.limits) patch["limits"] = data.limits;
      if (data.pix) patch["pix"] = data.pix;
      const { error } = await a.from("organizations").update(patch as never).eq("id", data.organizationId);
      if (error) throw new Error(error.message);
    }
    const subPatch: Record<string, unknown> = {};
    if (data.planId !== undefined) subPatch["plan_id"] = data.planId;
    if (data.subStatus) subPatch["status"] = data.subStatus;
    if (data.expiresAt !== undefined) subPatch["expires_at"] = data.expiresAt;
    if (Object.keys(subPatch).length) {
      await a.from("subscriptions").upsert({ organization_id: data.organizationId, ...subPatch } as never, { onConflict: "organization_id" });
      if (data.planId !== undefined) await a.from("organizations").update({ plan_id: data.planId }).eq("id", data.organizationId);
    }
    await audit(context.userId, data.organizationId, "platform.org_updated", data);
    return { ok: true };
  });

/** Criação idempotente do Plano Operador — superadmin apenas.
 * Não altera a assinatura de nenhuma empresa, nem valores existentes.
 */
export const platformCreateOperatorPlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requirePlatformAdmin(context);
    const a = await admin();
    const { data: existing, error: readError } = await a.from("plans")
      .select("id").eq("code", OPERATOR_PLAN_CODE).maybeSingle();
    if (readError) throw new Error(readError.message);
    if (existing) return { id: existing.id, created: false };
    const { data: created, error } = await a.from("plans")
      .insert({ ...OPERATOR_PLAN_DEFAULTS, limits: {}, features: OPERATOR_PLAN_DEFAULTS.features })
      .select("id").single();
    if (error || !created) {
      // Corrida de administradores: código UNIQUE garante plano único.
      if (error?.code === "23505") {
        const { data: concurrent } = await a.from("plans")
          .select("id").eq("code", OPERATOR_PLAN_CODE).maybeSingle();
        if (concurrent) return { id: concurrent.id, created: false };
      }
      throw new Error(error?.message ?? "Não foi possível criar o Plano Operador.");
    }
    await audit(context.userId, null, "platform.operator_plan_created",
      { id: created.id, code: OPERATOR_PLAN_CODE });
    return { id: created.id, created: true };
  });

export const platformUpdatePlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({
      id: z.string().uuid(),
      name: z.string().trim().min(1).max(80),
      description: z.string().max(400).nullable(),
      monthly_price: z.number().nonnegative().nullable(),
      yearly_price: z.number().nonnegative().nullable(),
      limits: z.record(z.string(), z.number().int().nonnegative().nullable()),
      features: z.record(z.string(), z.boolean()),
      status: z.enum(["active", "inactive"]),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requirePlatformAdmin(context);
    const a = await admin();
    const limits = Object.fromEntries(Object.entries(data.limits).filter(([, v]) => v !== null));
    const { id, ...rest } = data;
    const { error } = await a.from("plans").update({ ...rest, limits, features: data.features }).eq("id", id);
    if (error) throw new Error(error.message);
    await audit(context.userId, null, "platform.plan_updated", { id, name: data.name });
    return { ok: true };
  });

export const platformUpdateSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({
      trial_days: z.number().int().min(1).max(365),
      trial_plan_code: z.string().min(1),
      cancel_policy: z.enum(["end_of_period", "immediate"]),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requirePlatformAdmin(context);
    const a = await admin();
    await a.from("platform_settings").update({ ...data, updated_at: new Date().toISOString() }).eq("id", 1);
    await audit(context.userId, null, "platform.settings_updated", data);
    return { ok: true };
  });

export const platformAuditLog = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requirePlatformAdmin(context);
    const { data } = await context.supabase.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(100);
    return data ?? [];
  });

/** Superadmin: registra um Pix recebido manualmente e estende a assinatura. */
export const platformRecordPix = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({
      organizationId: z.string().uuid(),
      amount: z.number().positive().max(1_000_000),
      days: z.number().int().min(1).max(3650),
      reference: z.string().trim().max(200).nullable(),
      receiptId: z.string().uuid().optional(),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requirePlatformAdmin(context);
    const a = await admin();
    const { data: sub } = await a.from("subscriptions").select("id, expires_at").eq("organization_id", data.organizationId).maybeSingle();
    const now = Date.now();
    const cur = sub?.expires_at ? new Date(sub.expires_at).getTime() : 0;
    const base = cur > now ? cur : now;
    const expiresAt = new Date(base + data.days * 86_400_000).toISOString();
    const { data: saved, error } = await a.from("subscriptions")
      .upsert({ organization_id: data.organizationId, status: "ACTIVE", expires_at: expiresAt, current_period_end: expiresAt } as never, { onConflict: "organization_id" })
      .select("id").single();
    if (error) throw new Error(error.message);
    const { data: pay, error: pe } = await a.from("payments").insert({
      organization_id: data.organizationId, subscription_id: saved?.id ?? sub?.id ?? null,
      amount: data.amount, currency: "BRL", status: "paid", method: "pix", gateway: "manual",
      gateway_payment_id: data.reference, paid_at: new Date().toISOString(),
    }).select("id").single();
    if (pe) throw new Error(pe.message);
    if (data.receiptId) await (a as any).from("payment_receipts").update({ status: "approved", payment_id: pay?.id ?? null }).eq("id", data.receiptId).eq("organization_id", data.organizationId);
    await audit(context.userId, data.organizationId, "platform.pix_recorded", { amount: data.amount, days: data.days, expiresAt, reference: data.reference });
    return { ok: true, expiresAt };
  });

/** Histórico de pagamentos da empresa do usuário (RLS). */
export const listMyPayments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: orgId } = await context.supabase.rpc("user_org_id");
    const { data } = await context.supabase.from("payments").select("id, amount, currency, status, method, gateway_payment_id, paid_at, created_at").eq("organization_id", orgId!).order("created_at", { ascending: false }).limit(50);
    return data ?? [];
  });

const RECEIPT_COLS = "id, organization_id, amount, note, file_path, status, reject_reason, created_at";
type Receipt = { id: string; organization_id: string; amount: number | null; note: string | null; file_path: string; status: string; reject_reason: string | null; created_at: string };

/** Comprovantes enviados pela empresa do usuário (RLS). */
export const listMyReceipts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await (context.supabase as any).from("payment_receipts").select(RECEIPT_COLS).order("created_at", { ascending: false }).limit(50);
    return (data ?? []) as Receipt[];
  });

/** Registra um comprovante já enviado ao armazenamento. */
export const submitReceipt = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    filePath: z.string().regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|jpeg|png|pdf)$/i),
    amount: z.number().positive().max(1_000_000).nullable(),
    note: z.string().trim().max(500).nullable(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await (context.supabase as any).from("payment_receipts").insert({ file_path: data.filePath, amount: data.amount, note: data.note });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Comprovantes pendentes (superadmin), com link temporário do arquivo. */
export const platformListReceipts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requirePlatformAdmin(context);
    const a = await admin();
    const { data } = await (a as any).from("payment_receipts").select(RECEIPT_COLS).eq("status", "pending").order("created_at");
    const rows = (data ?? []) as Receipt[];
    return Promise.all(rows.map(async (r) => {
      const { data: u } = await a.storage.from("payment-receipts").createSignedUrl(r.file_path, 3600);
      return { ...r, url: u?.signedUrl ?? null };
    }));
  });

/** Recusa um comprovante (superadmin). */
export const platformRejectReceipt = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid(), reason: z.string().trim().min(1).max(300) }).parse(d))
  .handler(async ({ data, context }) => {
    await requirePlatformAdmin(context);
    const a = await admin();
    const { error } = await (a as any).from("payment_receipts").update({ status: "rejected", reject_reason: data.reason }).eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
