import { supabase } from "@/integrations/supabase/client";

export interface MaterialTexture {
  id: string;
  name: string;
  color_hex: string;
  texture_path: string | null;
  grain_direction: string;
  url: string | null;
}

/** Material name without a trailing thickness such as "15mm", "18 mm" or "15,4mm". */
export function materialBaseName(name: string): string {
  return name.trim().replace(/\s*\d+(?:[.,]\d+)?\s*mm\s*$/i, "").trim().replace(/\s+/g, " ");
}

/** Exact material names, ignoring accents, casing, redundant spacing and trailing thickness. */
export function materialKey(name: string): string {
  return materialBaseName(name.normalize("NFD").replace(/[\u0300-\u036f]/g, "")).toLocaleLowerCase("pt-BR");
}

export async function fetchNestingTextures(): Promise<MaterialTexture[]> {
  const data: { id: string; name: string; color_hex: string; texture_path: string | null; grain_direction: string }[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data: page, error } = await supabase
      .from("material_textures")
      .select("id,name,color_hex,texture_path,grain_direction")
      .order("name")
      .order("id")
      .range(offset, offset + 499);
    if (error) throw error;
    data.push(...page);
    if (page.length < 500) break;
  }

  const paths = [...new Set(data.map((row) => row.texture_path).filter((path): path is string => !!path))];
  const urls = new Map<string, string>();
  // Storage limits the number of signed paths per request; keep the catalog scalable.
  for (let i = 0; i < paths.length; i += 100) {
    const { data: signed, error: signError } = await supabase.storage.from("textures").createSignedUrls(paths.slice(i, i + 100), 3600);
    if (signError) throw signError;
    signed?.forEach((entry) => {
      if (entry.path && entry.signedUrl) urls.set(entry.path, entry.signedUrl);
    });
  }
  return data.map((row) => ({ ...row, url: row.texture_path ? urls.get(row.texture_path) ?? null : null }));
}