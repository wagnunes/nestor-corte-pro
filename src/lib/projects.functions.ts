import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Json } from "@/integrations/supabase/types";

const idSchema = z.object({ id: z.string().uuid() });

export const listProjects = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("projects")
      .select("id, name, client, updated_at")
      .order("updated_at", { ascending: false });
    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const loadProject = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => idSchema.parse(d))
  .handler(async ({ data, context }) => {
    const sb = context.supabase;
    const [p, pcs, nest] = await Promise.all([
      sb.from("projects").select("*").eq("id", data.id).maybeSingle(),
      sb.from("project_pieces").select("source, position, data").eq("project_id", data.id).order("position"),
      sb.from("nesting_results").select("data, stale").eq("project_id", data.id).maybeSingle(),
    ]);
    if (p.error) throw new Error(p.error.message);
    if (!p.data) throw new Error("Projeto não encontrado");
    if (pcs.error) throw new Error(pcs.error.message);
    if (nest.error) throw new Error(nest.error.message);
    return {
      id: p.data.id,
      projectData: p.data.project_data as Json,
      settings: p.data.settings as Json,
      grainYAxisVersion: p.data.grain_y_axis_version,
      pieces: (pcs.data ?? []).map((r) => ({ source: r.source, data: r.data as Json })),
      nesting: nest.data ? { data: nest.data.data as Json, stale: nest.data.stale } : null,
    };
  });

const saveSchema = z.object({
  id: z.string().uuid().nullable(),
  name: z.string().min(1).max(300),
  client: z.string().max(300).nullable(),
  projectData: z.any(),
  settings: z.any(),
  grainYAxisVersion: z.number().int(),
  pieces: z.array(z.object({ source: z.enum(["csv", "json", "merge"]), data: z.any() })),
  nesting: z.object({ data: z.any(), stale: z.boolean() }).nullable(),
});

export const saveProject = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => saveSchema.parse(d))
  .handler(async ({ data, context }) => {
    const sb = context.supabase;
    const userId = context.userId;
    const row = {
      user_id: userId,
      name: data.name,
      client: data.client,
      project_data: data.projectData as Json,
      settings: data.settings as Json,
      grain_y_axis_version: data.grainYAxisVersion,
    };
    let projectId = data.id;
    if (projectId) {
      const { data: upd, error } = await sb.from("projects").update(row).eq("id", projectId).select("id").maybeSingle();
      if (error) throw new Error(error.message);
      if (!upd) projectId = null;
    }
    if (!projectId) {
      const { data: ins, error } = await sb.from("projects").insert(row).select("id").single();
      if (error) throw new Error(error.message);
      projectId = ins.id;
    }
    const del = await sb.from("project_pieces").delete().eq("project_id", projectId);
    if (del.error) throw new Error(del.error.message);
    if (data.pieces.length) {
      const rows = data.pieces.map((p, i) => ({
        user_id: userId,
        project_id: projectId!,
        source: p.source,
        position: i,
        data: p.data as Json,
      }));
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await sb.from("project_pieces").insert(rows.slice(i, i + 500));
        if (error) throw new Error(error.message);
      }
    }
    if (data.nesting) {
      const { error } = await sb.from("nesting_results").upsert(
        { user_id: userId, project_id: projectId, data: data.nesting.data as Json, stale: data.nesting.stale },
        { onConflict: "project_id" },
      );
      if (error) throw new Error(error.message);
    } else {
      const { error } = await sb.from("nesting_results").delete().eq("project_id", projectId);
      if (error) throw new Error(error.message);
    }
    return { id: projectId };
  });

export const deleteProject = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => idSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("projects").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
