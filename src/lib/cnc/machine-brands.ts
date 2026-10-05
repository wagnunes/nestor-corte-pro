import { supabase } from "@/integrations/supabase/client";
import type { CncSettings } from "./cnc/types";
import type { MachineProfile } from "./cnc/profiles";

export interface MachineBrand {
  id: string;
  name: string;
  logo_path: string | null;
  profile_names: string[];
  /** Nome do pós-processador (.pp) associado à marca; null = sem pós. */
  post_name: string | null;
  /** Conteúdo do arquivo .pp associado à marca; null = sem pós. */
  post_source: string | null;
  logoUrl: string | null;
}

export const LOGO_BUCKET = "machine-logos";

export async function fetchMachineBrands(): Promise<MachineBrand[]> {
  const { data, error } = await supabase
    .from("machine_brands")
    .select("id,name,logo_path,profile_names,post_name,post_source")
    .order("name");
  if (error) throw error;
  const paths = data.map((b) => b.logo_path).filter((p): p is string => !!p);
  const urls = new Map<string, string>();
  if (paths.length) {
    const { data: signed } = await supabase.storage.from(LOGO_BUCKET).createSignedUrls(paths, 3600);
    signed?.forEach((s) => s.path && s.signedUrl && urls.set(s.path, s.signedUrl));
  }
  return data.map((b) => ({ ...b, logoUrl: b.logo_path ? urls.get(b.logo_path) ?? null : null }));
}

/** Nomes dos perfis permanentes de uma marca (a própria marca quando nenhum foi listado). */
export function brandProfileNames(b: Pick<MachineBrand, "name" | "profile_names">): string[] {
  return b.profile_names.length ? b.profile_names : [b.name];
}

/** Garante um perfil permanente (vazio se necessário) para cada perfil cadastrado nas marcas. */
export function ensureBrandProfiles(list: MachineProfile[], brands: MachineBrand[]): MachineProfile[] {
  const next = [...list];
  for (const b of brands) {
    for (const name of brandProfileNames(b)) {
      const id = `brand-${b.id}-${name}`;
      const existing = next.find((p) => p.id === id || p.name === name);
      if (existing) {
        if (!existing.builtin || existing.brandId !== b.id) {
          next[next.indexOf(existing)] = { ...existing, builtin: true, brandId: b.id };
        }
        continue;
      }
      next.push({
        id,
        name,
        createdAt: new Date().toISOString(),
        builtin: true,
        brandId: b.id,
        empty: true,
        settings: { tools: [] } as unknown as Omit<CncSettings, "author">,
      });
    }
  }
  return next;
}

/** Logo de marca cadastrada: pelo vínculo salvo ou pelo nome do perfil/máquina começando com a marca. */
export function customBrandLogo(profile: MachineProfile, brands: MachineBrand[]): string | null {
  const byId = profile.brandId ? brands.find((b) => b.id === profile.brandId) : undefined;
  if (byId) return byId.logoUrl;
  const norm = (v: string) => v.trim().replace(/\s+/g, " ").toUpperCase();
  const candidates = [profile.name, profile.settings.machineName ?? ""].map(norm);
  const match = brands.find((b) => candidates.some((c) => c === norm(b.name) || c.startsWith(norm(b.name) + " ")));
  return match?.logoUrl ?? null;
}
