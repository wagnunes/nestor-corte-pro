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

export const listProductionMembers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const [org, profiles, prod, access] = await Promise.all([
      (context.supabase as any).from("organization_members").select("user_id,role"),
      (context.supabase as any).from("profiles").select("user_id,name,email"),
      (context.supabase as any).from("production_members").select("user_id,role"),
      (context.supabase as any).from("production_station_access").select("station_id,user_id"),
    ]);
    if (org.error) throw new Error(org.error.message);
    if (profiles.error) throw new Error(profiles.error.message);
    if (prod.error) throw new Error(prod.error.message);
    if (access.error) throw new Error(access.error.message);
    const roles = new Map((prod.data ?? []).map((m: any) => [m.user_id, m.role]));
    const names = new Map<string, { name: string | null; email: string | null }>(
      (profiles.data ?? []).map((p: { user_id: string; name: string | null; email: string | null }) => [p.user_id, p]),
    );
    return {
      members: (org.data ?? []).map((m: any) => ({
        userId: m.user_id as string,
        orgRole: m.role as string,
        name: (names.get(m.user_id)?.name ?? "") as string,
        email: (names.get(m.user_id)?.email ?? "") as string,
        productionRole: (roles.get(m.user_id) ?? null) as "ADMIN" | "SUPERVISOR" | "OPERADOR" | null,
      })),
      access: (access.data ?? []) as Array<{station_id:string;user_id:string}>,
    };
  });

export const saveProductionMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    userId: z.string().uuid(), role: z.enum(["ADMIN","SUPERVISOR","OPERADOR"]),
  }).parse(d))
  .handler(async ({ context, data: input }) => {
    const { error } = await (context.supabase as any).rpc("manage_production_member", {
      p_user_id: input.userId, p_role: input.role,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const saveProductionStationAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    stationId: z.string().uuid(), userId: z.string().uuid(), allowed: z.boolean(),
  }).parse(d))
  .handler(async ({ context, data: input }) => {
    const { error } = await (context.supabase as any).rpc("manage_production_station_access", {
      p_station_id: input.stationId, p_user_id: input.userId, p_allowed: input.allowed,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Registra a primeira passagem física de uma peça pelo Corte. */
export const scanPieceAtCut = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    trackingCode: z.string().trim().min(1).max(150),
    eventKey: z.string().uuid(),
  }).parse(d))
  .handler(async ({context,data:input}) => {
    const {data,error} = await (context.supabase as any).rpc("register_cut_scan",{
      p_tracking_code:input.trackingCode, p_event_key:input.eventKey
    });
    if(error) throw new Error(error.message);
    return data?.[0] as {event_id:string;scanned_at:string;piece_unit_id:string;lot_code:string};
  });

/** Resumo por estação do lote. Consulta apenas linhas acessíveis via RLS. */
export const getProductionDashboard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ lotId: z.string().uuid() }).parse(d))
  .handler(async ({context,data:input}) => {
    const db = context.supabase as any;
    const [{count:total,error:unitError},{data:stations,error:stationError}] = await Promise.all([
      db.from("production_piece_units").select("id",{count:"exact",head:true}).eq("lot_id",input.lotId),
      db.from("production_stations").select("id,code,name,position,active").order("position")
    ]);
    if(unitError) throw new Error(unitError.message);
    if(stationError) throw new Error(stationError.message);
    const counts = new Map<string, Set<string>>();
    for (const station of stations ?? []) counts.set(station.id, new Set<string>());
    // Paginação evita truncamento silencioso do PostgREST.
    for (let start=0; start<50000; start+=1000) {
      const {data,error} = await db.from("production_events")
        .select("piece_unit_id,station_id,event_type").eq("lot_id",input.lotId)
        .range(start,start+999);
      if(error) throw new Error(error.message);
      for(const event of data ?? []) {
        if(event.piece_unit_id && event.station_id && counts.has(event.station_id))
          counts.get(event.station_id)!.add(event.piece_unit_id);
      }
      if((data ?? []).length<1000) break;
      if(start===49000) throw new Error("Limite de eventos excedido; painel requer paginação adicional.");
    }
    return {total:total ?? 0,stations:(stations ?? []).map((s:any) => ({
      id:s.id as string,code:s.code as string,name:s.name as string,
      position:s.position as number,active:s.active as boolean,
      processed:counts.get(s.id)?.size ?? 0
    }))};
  });

/** Primeira leitura de entrada na colagem de borda. */
export const scanPieceAtEdge = createServerFn({ method: "POST" })
 .middleware([requireSupabaseAuth])
 .inputValidator((d)=>z.object({trackingCode:z.string().trim().min(1).max(150),eventKey:z.string().uuid()}).parse(d))
 .handler(async ({context,data:input})=>{
   const {data,error}=await (context.supabase as any).rpc("register_edge_scan",{
     p_tracking_code:input.trackingCode,p_event_key:input.eventKey
   });
   if(error) throw new Error(error.message);
   return data?.[0] as {event_id:string;scanned_at:string;piece_unit_id:string;lot_code:string};
 });

/** Entrada em Limpeza e conferência, somente após a Colagem de borda. */
export const scanPieceAtCheck = createServerFn({method:"POST"})
 .middleware([requireSupabaseAuth])
 .inputValidator((d)=>z.object({trackingCode:z.string().trim().min(1).max(150),eventKey:z.string().uuid()}).parse(d))
 .handler(async ({context,data:input})=>{
   const {data,error}=await (context.supabase as any).rpc("register_check_scan",{
     p_tracking_code:input.trackingCode,p_event_key:input.eventKey
   });
   if(error) throw new Error(error.message);
   return data?.[0] as {event_id:string;scanned_at:string;piece_unit_id:string;lot_code:string};
 });

export const scanPieceAtPack=createServerFn({method:"POST"}).middleware([requireSupabaseAuth])
.inputValidator((d)=>z.object({trackingCode:z.string().trim().min(1).max(150),eventKey:z.string().uuid()}).parse(d))
.handler(async ({context,data:input})=>{
 const {data,error}=await (context.supabase as any).rpc("register_pack_scan",{p_tracking_code:input.trackingCode,p_event_key:input.eventKey});
 if(error)throw new Error(error.message);
 return data?.[0] as {event_id:string;scanned_at:string;piece_unit_id:string;lot_code:string};
});
export const listProductionVolumes=createServerFn({method:"POST"}).middleware([requireSupabaseAuth])
.inputValidator((d)=>z.object({lotId:z.string().uuid()}).parse(d))
.handler(async ({context,data:input})=>{
 const db=context.supabase as any;
 const [v,i]=await Promise.all([
 db.from("production_volumes").select("id,module_code,volume_number,status,created_at").eq("lot_id",input.lotId).order("volume_number"),
 db.from("production_volume_items").select("volume_id,piece_unit_id").eq("lot_id",input.lotId)]);
 if(v.error)throw new Error(v.error.message);if(i.error)throw new Error(i.error.message);
 return (v.data??[]).map((x:any)=>({...x,pieceCount:(i.data??[]).filter((y:any)=>y.volume_id===x.id).length}));
});
export const createProductionVolume=createServerFn({method:"POST"}).middleware([requireSupabaseAuth])
.inputValidator((d)=>z.object({lotId:z.string().uuid(),moduleCode:z.string().trim().min(1).max(120)}).parse(d))
.handler(async ({context,data:input})=>{
 const {data,error}=await (context.supabase as any).rpc("create_production_volume",{p_lot_id:input.lotId,p_module_code:input.moduleCode});
 if(error)throw new Error(error.message);return {id:data as string};
});
export const addProductionVolumePiece=createServerFn({method:"POST"}).middleware([requireSupabaseAuth])
.inputValidator((d)=>z.object({volumeId:z.string().uuid(),trackingCode:z.string().trim().min(1).max(150)}).parse(d))
.handler(async ({context,data:input})=>{
 const {data,error}=await (context.supabase as any).rpc("add_production_volume_piece",{p_volume_id:input.volumeId,p_tracking_code:input.trackingCode});
 if(error)throw new Error(error.message);return {id:data as string};
});

export const closeProductionVolume=createServerFn({method:"POST"}).middleware([requireSupabaseAuth])
.inputValidator((d)=>z.object({volumeId:z.string().uuid()}).parse(d))
.handler(async ({context,data:input})=>{
 const {data,error}=await (context.supabase as any).rpc("close_production_volume",{p_volume_id:input.volumeId});
 if(error)throw new Error(error.message);return {id:data as string};
});
