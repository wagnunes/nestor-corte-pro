import type { MaterialTexture } from "./material-textures";
import { resolveMaterialTexture } from "./material-texture-matcher";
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
  // Catalog is already restricted to the current organization by fetchNestingTextures.
  const textures: Record<string, SceneTexture> = {};
  let total = 0;
  for (const [key, value] of Object.entries(scene.textures ?? {})) {
    if (Object.keys(textures).length >= MAX_SCENE_TEXTURES) break;
    if (safeSceneTexture(value) && total + value.image.length <= MAX_SCENE_TEXTURE_CHARS) {
      textures[key] = value; total += value.image.length;
    }
  }
  const appearances = new Map<string, { color: [number, number, number]; textureKey?: string | undefined; source: "original" | "catalog" | "missing" }>();
  const ids = [...new Set(scene.parts.flatMap((part) => [
    part.material, part.edgeMaterial, ...(part.technicalFaces ?? []).flatMap(({ material }) => material ? [material] : []),
  ]))];
  for (const id of ids) {
    const original = scene.parts.find((p) => p.material === id && p.appearanceSource === "original");
    if (original) {
      appearances.set(id, { color: original.color, textureKey: original.textureKey && textures[original.textureKey] ? original.textureKey : undefined, source: "original" });
      continue;
    }
    const primary = resolveMaterialTexture(scene.materialNames[id] ?? id, catalog);
    const secondary = primary.status === "missing" ? resolveMaterialTexture(id.replaceAll("_", " "), catalog) : primary;
    const match = primary.texture ?? secondary.texture ?? undefined;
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
      // Walls keep their architectural colours; they never carry a catalog material.
      if (part.kind === "parede") return part;
      const face = appearances.get(part.material);
      const edge = appearances.get(part.edgeMaterial);
      const technicalFaces = part.technicalFaces?.map((region) => {
        const appearance = region.material ? appearances.get(region.material) : undefined;
        return appearance && appearance.source !== "missing" ? { ...region, appearance } : region;
      });
      return { ...part, ...(technicalFaces && { technicalFaces }), color: face?.color ?? UNREFERENCED_COLOR, edgeColor: edge?.color ?? UNREFERENCED_COLOR,
        appearanceSource: face?.source ?? "missing", textureKey: face?.textureKey, edgeTextureKey: edge?.textureKey };
    }),
  };
}
/** Ajuste visual por material — só aparência 3D, nunca dados de produção. */
export interface SceneMaterialCalibration {
  brightness: number; // 0.5..1.5
  contrast: number; // 0.5..1.5
  saturation: number; // 0..2
  tint: string; // #rrggbb, #ffffff = neutro
  scale: number; // 0.25..4 (tamanho do desenho)
  rotation: 0 | 90;
  textureMix: number; // 0..1
}

export const NEUTRAL_CALIBRATION: SceneMaterialCalibration = {
  brightness: 1, contrast: 1, saturation: 1, tint: "#ffffff", scale: 1, rotation: 0, textureMix: 1,
};

const clamp = (v: unknown, lo: number, hi: number, d: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;

export function sanitizeCalibration(v: unknown): SceneMaterialCalibration {
  const o = (v && typeof v === "object" ? v : {}) as Partial<Record<keyof SceneMaterialCalibration, unknown>>;
  return {
    brightness: clamp(o.brightness, 0.5, 1.5, 1),
    contrast: clamp(o.contrast, 0.5, 1.5, 1),
    saturation: clamp(o.saturation, 0, 2, 1),
    tint: typeof o.tint === "string" && hexRgb(o.tint) ? o.tint.toLowerCase() : "#ffffff",
    scale: clamp(o.scale, 0.25, 4, 1),
    rotation: o.rotation === 90 ? 90 : 0,
    textureMix: clamp(o.textureMix, 0, 1, 1),
  };
}

export function sanitizeCalibrations(v: unknown): Record<string, SceneMaterialCalibration> {
  const out: Record<string, SceneMaterialCalibration> = {};
  if (!v || typeof v !== "object") return out;
  for (const [k, c] of Object.entries(v as Record<string, unknown>).slice(0, 200)) {
    if (typeof k === "string" && k.length <= 120) out[k] = sanitizeCalibration(c);
  }
  return out;
}

export function isNeutralCalibration(c: SceneMaterialCalibration): boolean {
  return (Object.keys(NEUTRAL_CALIBRATION) as (keyof SceneMaterialCalibration)[]).every((k) => c[k] === NEUTRAL_CALIBRATION[k]);
}

/** Mesma fórmula do shader, para cores sem textura e testes. */
export function applyCalibration(rgb: [number, number, number], c: SceneMaterialCalibration): [number, number, number] {
  const t = hexRgb(c.tint) ?? [255, 255, 255];
  let v = rgb.map((x) => x / 255);
  v = v.map((x) => (x - 0.5) * c.contrast + 0.5);
  v = v.map((x) => x * c.brightness);
  const l = 0.2126 * v[0]! + 0.7152 * v[1]! + 0.0722 * v[2]!;
  v = v.map((x, i) => (l + (x - l) * c.saturation) * (t[i]! / 255));
  return v.map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255)) as [number, number, number];
}
