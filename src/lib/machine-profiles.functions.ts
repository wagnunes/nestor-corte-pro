import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Conjunto de perfis de máquina da empresa (uma linha por organização). */
export const getMachineProfileSet = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("machine_profile_sets" as never)
      .select("profiles, deleted_builtins, updated_at")
      .maybeSingle();
    if (error) throw new Error((error as { message: string }).message);
    const row = data as { profiles: unknown; deleted_builtins: unknown; updated_at: string } | null;
    if (!row) return null;
    return {
      profiles: JSON.stringify(Array.isArray(row.profiles) ? row.profiles : []),
      deletedBuiltins: Array.isArray(row.deleted_builtins) ? (row.deleted_builtins as string[]) : [],
      updatedAt: row.updated_at,
    };
  });

export const saveMachineProfileSet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        profiles: z.array(z.record(z.string(), z.unknown())).max(500),
        deletedBuiltins: z.array(z.string().max(100)).max(50),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: org, error: orgErr } = await context.supabase.rpc("user_org_id");
    if (orgErr || !org) throw new Error("Usuário sem empresa");
    const { error } = await context.supabase.from("machine_profile_sets" as never).upsert(
      {
        organization_id: org,
        profiles: data.profiles,
        deleted_builtins: data.deletedBuiltins,
        updated_by: context.userId,
      } as never,
      { onConflict: "organization_id" },
    );
    if (error) throw new Error((error as { message: string }).message);
    return { ok: true };
  });
