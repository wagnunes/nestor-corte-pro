import { supabase } from "@/integrations/supabase/client";

export interface MaterialTexture {
  id: string;
  name: string;
  color_hex: string;
  texture_path: string | null;
  grain_direction: string;
  url: string | null;
  brand?: string | null;
  category?: string;
  organization_id?: string;
  /** Aliases explicitly confirmed by the user for imported material names. */
  aliases?: string[];
}

/** Material name without a trailing thickness such as "15mm", "18 mm" or "15,4mm". */
export function materialBaseName(name: string): string {
  return name.trim().replace(/\s*\d+(?:[.,]\d+)?\s*mm\s*$/i, "").trim().replace(/\s+/g, " ");
}

/** Exact material names, ignoring accents, casing, redundant spacing and trailing thickness. */
export function materialKey(name: string): string {
  return materialBaseName(name.normalize("NFD").replace(/[\u0300-\u036f]/g, "")).toLocaleLowerCase("pt-BR");
}

/** Pastas da biblioteca de texturas, uma por importador. */
export const TEXTURE_FOLDERS = [
  { id: "f4g", label: "Felder F4G" },
  { id: "rhex", label: "SMART / Gabster (.rhex)" },
  { id: "json", label: "JSON padrão" },
  { id: "csv", label: "Planilha CSV" },
  { id: "dxf", label: "DXF" },
  { id: "pdf", label: "PDF / Promob" },
  { id: "outras", label: "Outras texturas" },
] as const;
export type TextureFolderId = (typeof TEXTURE_FOLDERS)[number]["id"];

/** Pasta do importador a partir do arquivo de origem da peça (extensão). */
export function importerFolderForFile(file: string | null | undefined): TextureFolderId {
  const f = (file ?? "").toLowerCase();
  if (/\.f4g$/.test(f) || /\.(xls|xlsx|tsv)$/.test(f)) return "f4g";
  if (/\.rhex$/.test(f)) return "rhex";
  if (/\.json$/.test(f)) return "json";
  if (/\.(csv|txt)$/.test(f)) return "csv";
  if (/\.dxf$/.test(f)) return "dxf";
  if (/\.pdf$/.test(f)) return "pdf";
  return "outras";
}

export async function currentTextureOrganizationId(): Promise<string> {
  const { data, error } = await supabase.rpc("user_org_id");
  if (error || !data) throw new Error("Não foi possível identificar a empresa atual para consultar as texturas.");
  return data;
}

export async function fetchNestingTextures(): Promise<MaterialTexture[]> {
  const orgId = await currentTextureOrganizationId();
  const data: Omit<MaterialTexture, "url">[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data: page, error } = await supabase
      .from("material_textures")
      .select("id,name,brand,category,color_hex,texture_path,grain_direction,organization_id,aliases")
      .eq("organization_id", orgId)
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
/** Cor média real da imagem (amostrada), em #rrggbb. */
export function averageColorHex(data: Uint8ClampedArray): string {
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3]! < 8) continue;
    r += data[i]!; g += data[i + 1]!; b += data[i + 2]!; n++;
  }
  if (!n) return "#d9d9d9";
  return "#" + [r, g, b].map((v) => Math.round(v / n).toString(16).padStart(2, "0")).join("");
}

export async function imageAverageColor(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  try {
    const c = document.createElement("canvas"); c.width = 64; c.height = 64;
    const ctx = c.getContext("2d"); if (!ctx) return "#d9d9d9";
    ctx.drawImage(bmp, 0, 0, 64, 64);
    return averageColorHex(ctx.getImageData(0, 0, 64, 64).data);
  } finally { bmp.close(); }
}

/** Validates and persists a catalog image. A failed database write rolls back the new storage file. */
export async function saveMaterialTexture(input: {
  name: string;
  file?: File | null;
  colorHex: string;
  grain: "vertical" | "horizontal" | "none";
  brand?: string | null;
  category?: "madeirado" | "unicolor" | "pedra" | "tecido" | "outros";
  existingId?: string | undefined;
  existingPath?: string | null | undefined;
  aliases?: string[];
}): Promise<string> {
  const orgId = await currentTextureOrganizationId();
  const { data: user, error: authError } = await supabase.auth.getUser();
  if (authError || !user.user) throw new Error("Sessão expirada");
  let texture_path = input.existingPath ?? null;
  let uploadedPath: string | null = null;
  if (input.file) {
    const file = input.file;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error("Use JPG, PNG ou WEBP");
    if (file.size > 8 * 1024 * 1024) throw new Error("Imagem acima de 8 MB");
    let bitmap: ImageBitmap;
    try { bitmap = await createImageBitmap(file); }
    catch { throw new Error("A imagem selecionada não pôde ser lida."); }
    try {
      if (bitmap.width < 1 || bitmap.height < 1 || bitmap.width * bitmap.height > 40_000_000)
        throw new Error("Dimensões da imagem inválidas ou excessivas.");
    } finally { bitmap.close(); }
    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    uploadedPath = `${user.user.id}/${crypto.randomUUID()}.${ext}`;
    const up = await supabase.storage.from("textures").upload(uploadedPath, file, { contentType: file.type });
    if (up.error) throw up.error;
    texture_path = uploadedPath;
  }
  try {
    const row = {
      name: input.name.trim(), color_hex: input.colorHex, grain_direction: input.grain,
      brand: input.brand?.trim() || null,
      category: input.category ?? (input.grain === "none" ? "unicolor" : "madeirado"),
      texture_path,
      ...(input.aliases ? { aliases: input.aliases } : {}),
    };
    if (input.existingId) {
      const { data, error } = await supabase.from("material_textures").update(row)
        .eq("id", input.existingId).eq("organization_id", orgId).select("id").single();
      if (error || !data) throw error ?? new Error("Textura não encontrada nesta empresa.");
      if (uploadedPath && input.existingPath && input.existingPath !== uploadedPath)
        void supabase.storage.from("textures").remove([input.existingPath]);
      return data.id;
    }
    const { data, error } = await supabase.from("material_textures")
      .insert({ ...row, organization_id: orgId, user_id: user.user.id })
      .select("id").single();
    if (error || !data) throw error ?? new Error("Não foi possível cadastrar a textura.");
    return data.id;
  } catch (error) {
    if (uploadedPath) await supabase.storage.from("textures").remove([uploadedPath]);
    throw error;
  }
}

/** Backwards-compatible import API used by the Ambiente 3D form. */
export async function uploadMaterialTexture(input: { name: string; file: File; colorHex: string; grain: "vertical" | "horizontal" | "none"; existingId?: string | undefined; existingPath?: string | null | undefined }): Promise<string> {
  return saveMaterialTexture(input);
}
