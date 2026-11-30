/* eslint-disable @typescript-eslint/no-explicit-any -- tipos gerados do banco ainda não incluem a migração de reservas de sobras */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { parseStoredOffcutId } from "@/lib/cnc/offcut-id-barcode";
import { isOffcutSizeValid, offcutSizeRequirement } from "@/lib/cnc/offcuts";

interface OffcutRow {
  id: string;
  material: string;
  thickness: number | string;
  width: number | string;
  height: number | string;
  source: string;
  notes: string | null;
  created_at: string;
  reserved_project_id: string | null;
  origin_project_id: string | null;
  consumed_at: string | null;
  consumed_project_id: string | null;
  reserved_at: string | null;
}

/** Bloqueia alterações gerenciais de estoque por empresas com Plano Operador.
 * A autorização é validada em servidor com a identidade autenticada.
 */
async function requireOffcutManagementPermission(supabase: any) {
  const { data: isAdmin, error: adminError } = await supabase.rpc("is_platform_admin");
  if (adminError) throw new Error("Falha ao verificar permissões de estoque.");
  if (isAdmin) return;
  const { data: orgId, error: orgError } = await supabase.rpc("user_org_id");
  if (orgError || !orgId) throw new Error("Empresa não identificada.");
  const { data: subscription, error: subscriptionError } = await supabase
    .from("subscriptions").select("plan:plans(code)")
    .eq("organization_id", orgId).maybeSingle();
  if (subscriptionError) throw new Error("Falha ao verificar o plano da empresa.");
  const plan = (subscription as { plan?: { code?: string } | { code?: string }[] } | null)?.plan;
  const code = Array.isArray(plan) ? plan[0]?.code : plan?.code;
  if (code === "operador") throw new Error("Plano Operador: gestão do estoque não autorizada.");
}

export const listOffcuts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ projectId: z.string().uuid().nullable() }).parse(d))
  .handler(async ({ data: input, context }) => {
    // A reserva só reaparece no nesting do MESMO projeto.
    const query = (context.supabase as any).from("offcuts")
      .select("id, material, thickness, width, height, source, notes, created_at, reserved_project_id")
      .is("consumed_at", null);
    const { data, error } = await (
      input.projectId
        ? query.or(`reserved_project_id.is.null,reserved_project_id.eq.${input.projectId}`)
        : query.is("reserved_project_id", null)
    ).order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Omit<OffcutRow, "origin_project_id" | "consumed_at" | "consumed_project_id" | "reserved_at">[]).map((r) => ({
      ...r,
      thickness: Number(r.thickness),
      width: Number(r.width),
      height: Number(r.height),
    }));
  });

/** Lista completa do estoque, incluindo sobras já usadas (para a tela Estoque). */
export const listAllOffcuts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await (context.supabase as any)
      .from("offcuts")
      .select(
        "id, material, thickness, width, height, source, notes, origin_project_id, consumed_at, consumed_project_id, reserved_project_id, reserved_at, created_at",
      )
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return ((data ?? []) as OffcutRow[]).map((r) => ({
      ...r,
      thickness: Number(r.thickness),
      width: Number(r.width),
      height: Number(r.height),
    }));
  });

const offcutInput = z.object({
  material: z.string().trim().min(1).max(200),
  thickness: z.number().positive().max(200),
  width: z.number(),
  height: z.number(),
  source: z.enum(["manual", "auto"]),
  notes: z.string().trim().max(500).nullable(),
  originProjectId: z.string().uuid().nullable(),
});

export const createOffcuts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    items: z.array(offcutInput).min(1).max(200),
    sizeSettings: z.object({
      offcutMinArea: z.number().finite().optional(),
      offcutMinSide: z.number().finite().optional(),
    }).optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    await requireOffcutManagementPermission(context.supabase);
    if (data.items.some(({ width, height }) => !isOffcutSizeValid(width, height, data.sizeSettings))) {
      throw new Error(offcutSizeRequirement(data.sizeSettings));
    }
    const rows = data.items.map((i) => ({
      user_id: context.userId,
      material: i.material,
      thickness: i.thickness,
      width: i.width,
      height: i.height,
      source: i.source,
      notes: i.notes,
      origin_project_id: i.originProjectId,
    }));
    const { error } = await (context.supabase as any).from("offcuts").insert(rows);
    if (error) throw new Error(error.message);
    return { count: rows.length };
  });

export const deleteOffcut = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await requireOffcutManagementPermission(context.supabase);
    // Não apagar uma sobra já consumida ou reservada: preserva o histórico
    // de estoque e impede apagar fisicamente uma reserva ativa por engano.
    const { data: deleted, error } = await (context.supabase as any).from("offcuts")
      .delete().eq("id", data.id)
      .is("consumed_at", null).is("reserved_project_id", null)
      .select("id");
    if (error) throw new Error(error.message);
    if (!deleted?.length) throw new Error("Sobra reservada, consumida ou inexistente. Não é possível excluí-la.");
    return { ok: true };
  });

/** Reserva exclusivamente as sobras referenciadas no nesting salvo no banco.
 * As reservas NÃO são baixas de estoque e são atualizadas quando o plano muda.
 */
export const reserveProjectOffcuts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ projectId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await requireOffcutManagementPermission(context.supabase);
    const result = await (context.supabase as any).rpc("reserve_project_offcuts", { p_project_id: data.projectId });
    if (result.error) {
      // O saveProject roda em outra transação. Se a reserva falhar (por exemplo,
      // outra ordem já reservou a sobra), nunca deixar um nesting salvo como
      // válido para exportação após esse erro.
      const invalidation = await (context.supabase as any).from("nesting_results")
        .update({ stale: true }).eq("project_id", data.projectId);
      if (invalidation.error) {
        throw new Error(`Reserva falhou: ${result.error.message}. Atenção: não foi possível invalidar o plano remoto: ${invalidation.error.message}`);
      }
      throw new Error(`Reserva não efetuada: ${result.error.message}. O plano foi marcado como desatualizado; reprocesse o nesting.`);
    }
    return { reserved: Number(result.data ?? 0) };
  });

/** Uma única leitura do ID já reservado dispara a baixa definitiva no servidor.
 * Bipagem repetida é idempotente e não registra uma segunda movimentação.
 */
export const consumeOffcutByScan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ barcode: z.string().min(1).max(128) }).parse(d))
  .handler(async ({ data, context }) => {
    const id = parseStoredOffcutId(data.barcode);
    if (!id) throw new Error("Etiqueta sem ID único. Imprima a etiqueta cadastrada na tela Estoque.");
    const { data: state, error } = await (context.supabase as any).rpc("consume_reserved_offcut", { p_offcut_id: id });
    if (error) throw new Error(error.message);
    // O resumo vem da MESMA transação da baixa. Não consulta outra vez:
    // eventual falha da segunda consulta poderia aparentar erro após consumo.
    const response = z.object({
      status: z.enum(["consumed", "already_consumed"]),
      id: z.string().uuid(),
      material: z.string(),
      width: z.number(),
      height: z.number(),
      thickness: z.number(),
      consumed_at: z.string(),
      project_id: z.string().uuid().nullable(),
    }).parse(state);
    return {
      status: response.status,
      offcut: {
        id: response.id,
        material: response.material,
        width: response.width,
        height: response.height,
        thickness: response.thickness,
        consumed_at: response.consumed_at,
        consumed_project_id: response.project_id,
      },
    };
  });

export const releaseOffcutReservation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await requireOffcutManagementPermission(context.supabase);
    const { data: released, error } = await (context.supabase as any).rpc("release_reserved_offcut", { p_offcut_id: data.id });
    if (error) throw new Error(error.message);
    return { released: !!released };
  });
