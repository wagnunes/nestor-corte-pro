import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { CncTool } from "@/lib/cnc/cnc/types";

const toolSchema = z
  .object({
    number: z.number().int().positive(),
    description: z.string().max(200),
    diameter: z.number().positive(),
  })
  .passthrough();

export interface ToolPreset {
  id: string;
  name: string;
  tools: CncTool[];
  updated_at: string;
}

export const listToolPresets = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("tool_presets")
      .select("id, name, tools, updated_at")
      .order("name");
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => ({ ...r, tools: (Array.isArray(r.tools) ? r.tools : []) as unknown as CncTool[] })) as ToolPreset[];
  });

/** Cria ou atualiza (por nome) um conjunto de ferramentas do usuário. */
export const saveToolPreset = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ name: z.string().trim().min(1).max(120), tools: z.array(toolSchema).max(500) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("tool_presets")
      .upsert({ user_id: context.userId, name: data.name, tools: data.tools as never }, { onConflict: "user_id,name" });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteToolPreset = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("tool_presets").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
