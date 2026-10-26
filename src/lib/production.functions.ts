/* Fase 1 — leitura de lotes e liberação transacional no banco. */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const listProductionLots = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await (context.supabase as any)
      .from("production_lots")
      .select("id,code,project_name,client_name,status,released_at,source_project_id")
      .order("released_at", { ascending: false }).limit(100);
    if (error) throw new Error(error.message);
    return (data ?? []) as Array<{ id: string; code: string; project_name: string; client_name: string | null; status: string; released_at: string; source_project_id: string }>;
  });

export const listProductionUnits = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ lotId: z.string().uuid() }).parse(d))
  .handler(async ({ context, data: input }) => {
    const { data, error } = await (context.supabase as any)
      .from("production_piece_units")
      .select("id,source_piece_id,source_piece_code,copy_number,tracking_code,piece_snapshot")
      .eq("lot_id", input.lotId).order("source_piece_code").order("copy_number").limit(5000);
    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const releaseProductionLot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ projectId: z.string().uuid() }).parse(d))
  .handler(async ({ context, data: input }) => {
    const { data, error } = await (context.supabase as any)
      .rpc("release_production_lot", { p_project_id: input.projectId });
    if (error) throw new Error(error.message);
    return { lotId: data as string };
  });

export const listProductionStations = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await (context.supabase as any).from("production_stations")
      .select("id,code,name,position,active").order("position");
    if (error) throw new Error(error.message);
    return (data ?? []) as Array<{ id: string; code: string; name: string; position: number; active: boolean }>;
  });

export const saveProductionStation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    id: z.string().uuid().nullable(), code: z.string().trim().min(1).max(40),
    name: z.string().trim().min(1).max(120), position: z.number().int().min(1).max(100),
    active: z.boolean(),
  }).parse(d))
  .handler(async ({ context, data: input }) => {
    const { data, error } = await (context.supabase as any).rpc("manage_production_station", {
      p_station_id: input.id, p_code: input.code, p_name: input.name,
      p_position: input.position, p_active: input.active,
    });
    if (error) throw new Error(error.message);
    return { id: data as string };
  });
