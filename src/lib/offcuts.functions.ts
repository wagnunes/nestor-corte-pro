import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const listOffcuts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("offcuts")
      .select("id, material, thickness, width, height, source, notes, created_at")
      .is("consumed_at", null)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => ({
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
    const { data, error } = await context.supabase
      .from("offcuts")
      .select(
        "id, material, thickness, width, height, source, notes, origin_project_id, consumed_at, consumed_project_id, created_at",
      )
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => ({
      ...r,
      thickness: Number(r.thickness),
      width: Number(r.width),
      height: Number(r.height),
    }));
  });

const offcutInput = z.object({
  material: z.string().trim().min(1).max(200),
  thickness: z.number().positive().max(200),
  width: z.number().min(900).max(10000),
  height: z.number().min(900).max(10000),
  source: z.enum(["manual", "auto"]),
  notes: z.string().trim().max(500).nullable(),
  originProjectId: z.string().uuid().nullable(),
});

export const createOffcuts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ items: z.array(offcutInput).min(1).max(200) }).parse(d))
  .handler(async ({ data, context }) => {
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
    const { error } = await context.supabase.from("offcuts").insert(rows);
    if (error) throw new Error(error.message);
    return { count: rows.length };
  });

export const deleteOffcut = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("offcuts").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const consumeOffcuts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ ids: z.array(z.string().uuid()).min(1).max(500), projectId: z.string().uuid() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("offcuts")
      .update({ consumed_at: new Date().toISOString(), consumed_project_id: data.projectId })
      .in("id", data.ids)
      .is("consumed_at", null);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
