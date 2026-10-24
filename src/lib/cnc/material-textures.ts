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

/** Cria ou substitui a textura do catálogo pelo nome exato do material. */
export async function uploadMaterialTexture(input: { name: string; file: File; colorHex: string; grain: "vertical" | "horizontal" | "none"; existingId?: string | undefined; existingPath?: string | null | undefined }): Promise<string> {
  const { file } = input;
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error("Use JPG, PNG ou WEBP");
  if (file.size > 8 * 1024 * 1024) throw new Error("Imagem acima de 8 MB");
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) throw new Error("Sessão expirada");
  const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const texture_path = `${u.user.id}/${crypto.randomUUID()}.${ext}`;
  const up = await supabase.storage.from("textures").upload(texture_path, file, { contentType: file.type });
  if (up.error) throw up.error;
  const row = { name: input.name, color_hex: input.colorHex, grain_direction: input.grain, texture_path };
  if (input.existingId) {
    const { error } = await supabase.from("material_textures").update(row).eq("id", input.existingId);
    if (error) throw error;
    if (input.existingPath) await supabase.storage.from("textures").remove([input.existingPath]);
    return input.existingId;
  }
  const { data, error } = await supabase.from("material_textures")
    .insert({ ...row, category: input.grain === "none" ? "unicolor" : "madeirado", user_id: u.user.id }).select("id").single();
  if (error) throw error;
  return data.id;
}
