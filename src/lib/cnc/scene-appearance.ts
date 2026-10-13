import type { MaterialTexture } from "./material-textures";
import { materialKey } from "./material-textures";
import type { Promob3DScene, SceneTexture } from "./promob-3d";

/** Display fallback, never a claimed material color. */
export const UNREFERENCED_COLOR: [number, number, number] = [190, 194, 197];
export const MAX_SCENE_TEXTURES = 32;
export const MAX_TEXTURE_CHARS = 180_000;
export const MAX_SCENE_TEXTURE_CHARS = 4_000_000;

export function safeSceneTexture(value: SceneTexture | null | undefined): value is SceneTexture {
  return !!value && typeof value.image === "string" && value.image.length <= MAX_TEXTURE_CHARS &&
    /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(value.image) &&
    Number.isFinite(value.aspect) && value.aspect > 0 && value.aspect <= 100;
}

export function hexRgb(hex: string): [number, number, number] | null {
  if (!/^#[\da-f]{6}$/i.test(hex)) return null;
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

/** Embed bounded, raster-only copies; private signed URLs never enter shared scenes. */
export async function loadSceneTexture(url: string, grain: string): Promise<SceneTexture | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  let bitmap: ImageBitmap | undefined;
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok || !/^image\/(jpeg|png|webp)$/i.test(response.headers.get("content-type")?.split(";")[0] ?? "")) return null;
    const blob = await response.blob();
    if (blob.size > 8_000_000) return null;
    bitmap = await createImageBitmap(blob);
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 40_000_000) return null;
    const canvas = document.createElement("canvas");
    const factor = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * factor));
    canvas.height = Math.max(1, Math.round(bitmap.height * factor));
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const texture = { image: canvas.toDataURL("image/jpeg", 0.85), aspect: canvas.width / canvas.height, grainDirection: grain };
    return safeSceneTexture(texture) ? texture : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    bitmap?.close();
  }
}

type TextureLoader = (url: string, grain: string) => Promise<SceneTexture | null>;

/** Exact, unambiguous references only. Resolution does not change geometry or production data. */
export async function resolveSceneAppearance(
  scene: Promob3DScene,
  catalog: MaterialTexture[],
  load: TextureLoader = loadSceneTexture,
): Promise<Promob3DScene> {
  const byName = new Map<string, MaterialTexture[]>();
  for (const row of catalog) {
    const key = materialKey(row.name);
    byName.set(key, [...(byName.get(key) ?? []), row]);
  }
  const textures: Record<string, SceneTexture> = {};
  let total = 0;
  for (const [key, value] of Object.entries(scene.textures ?? {})) {
    if (Object.keys(textures).length >= MAX_SCENE_TEXTURES) break;
    if (safeSceneTexture(value) && total + value.image.length <= MAX_SCENE_TEXTURE_CHARS) {
      textures[key] = value; total += value.image.length;
    }
  }
  const appearances = new Map<string, { color: [number, number, number]; textureKey?: string | undefined; source: "original" | "catalog" | "missing" }>();
  const ids = [...new Set(scene.parts.flatMap((p) => [p.material, p.edgeMaterial]))];
  for (const id of ids) {
    const original = scene.parts.find((p) => p.material === id && p.appearanceSource === "original");
    if (original) {
      appearances.set(id, { color: original.color, textureKey: original.textureKey && textures[original.textureKey] ? original.textureKey : undefined, source: "original" });
      continue;
    }
    const keys = [...new Set([materialKey(scene.materialNames[id] ?? id), materialKey(id.replaceAll("_", " "))])];
    const matches = [...new Map(keys.flatMap((k) => byName.get(k) ?? []).map((row) => [row.id, row])).values()];
    const match = matches.length === 1 ? matches[0] : undefined;
    const rgb = match ? hexRgb(match.color_hex) : null;
    if (!match || !rgb) { appearances.set(id, { color: UNREFERENCED_COLOR, source: "missing" }); continue; }
    let textureKey: string | undefined;
    const key = `catalog:${match.id}`;
    if (textures[key]) textureKey = key;
    else if (match.url && Object.keys(textures).length < MAX_SCENE_TEXTURES) {
      const texture = await load(match.url, match.grain_direction);
      if (safeSceneTexture(texture) && total + texture.image.length <= MAX_SCENE_TEXTURE_CHARS) {
        textures[key] = texture; total += texture.image.length; textureKey = key;
      }
    }
    appearances.set(id, { color: rgb, textureKey, source: "catalog" });
  }
  return {
    ...scene, textures,
    unknownMaterials: ids.filter((id) => appearances.get(id)?.source === "missing"),
    parts: scene.parts.map((part) => {
      const face = appearances.get(part.material);
      const edge = appearances.get(part.edgeMaterial);
      return { ...part, color: face?.color ?? UNREFERENCED_COLOR, edgeColor: edge?.color ?? UNREFERENCED_COLOR,
        appearanceSource: face?.source ?? "missing", textureKey: face?.textureKey, edgeTextureKey: edge?.textureKey };
    }),
  };
}