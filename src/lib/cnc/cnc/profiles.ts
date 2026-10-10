import { DEFAULT_CNC_SETTINGS, type CncSettings } from "./types";

/**
 * Perfis de máquina: salvos fora do projeto (localStorage próprio), para
 * reutilizar ferramentas, avanços, rotações e parâmetros em novos projetos.
 *
 * Perfis de marca cadastrada permanecem disponíveis mesmo sem configuração;
 * os perfis fixos de código podem ser removidos pelo operador.
 */

const PROFILES_KEY = "cnc-nest-pro:machine-profiles:v1";
/** Ids de perfis fixos excluídos pelo usuário: não são recriados automaticamente. */
const DELETED_BUILTINS_KEY = "cnc-nest-pro:machine-profiles:deleted-builtins:v1";

export type ProfileBrand = "raizen" | "mach" | "etools";

export interface MachineProfile {
  id: string;
  name: string;
  createdAt: string;
  settings: Omit<CncSettings, "author">;
  /** Marca do perfil fixo; ausente em perfis comuns criados pelo usuário. */
  brand?: ProfileBrand;
  /** Marca cadastrada pelo usuário (tabela machine_brands) que torna o perfil permanente. */
  brandId?: string;
  /** Perfil embutido ou cadastrado como marca (a exclusão depende de brandId). */
  builtin?: boolean;
  /** true = perfil sem configuração salva ainda. */
  empty?: boolean;
}

/** Perfis fixos de marca, salvo quando removidos pelo operador. */
export const BUILTIN_PROFILES: ReadonlyArray<{ brand: ProfileBrand; id: string; name: string }> = [
  { brand: "raizen", id: "builtin-raizen", name: "RAIZEN MACHINE" },
  { brand: "mach", id: "builtin-mach", name: "MACH DUO" },
  { brand: "etools", id: "builtin-etools", name: "ETOOLS" },
];

function emptyProfile(brand: ProfileBrand, id: string, name: string): MachineProfile {
  return {
    id,
    name,
    createdAt: new Date().toISOString(),
    brand,
    builtin: true,
    empty: true,
    settings: { tools: [] } as unknown as Omit<CncSettings, "author">,
  };
}

function loadDeletedBuiltinIds(): Set<string> {
  try {
    const raw = localStorage.getItem(DELETED_BUILTINS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

/** Registra a exclusão definitiva de um perfil fixo: ele não será recriado. */
export function markBuiltinDeleted(id: string): void {
  if (!BUILTIN_PROFILES.some((b) => b.id === id)) return;
  const ids = loadDeletedBuiltinIds();
  ids.add(id);
  localStorage.setItem(DELETED_BUILTINS_KEY, JSON.stringify([...ids]));
  notifyProfilesChanged();
}

/** Evento disparado a cada gravação local, consumido pela sincronização em nuvem. */
export const PROFILES_CHANGED_EVENT = "cnc-profiles-changed";
/** Evento disparado quando perfis vindos da nuvem substituem os locais. */
export const PROFILES_PULLED_EVENT = "cnc-profiles-pulled";

function notifyProfilesChanged(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(PROFILES_CHANGED_EVENT));
}

export function loadDeletedBuiltins(): string[] {
  return [...loadDeletedBuiltinIds()];
}

/** Substitui perfis e tombstones locais pelos da nuvem, sem reenviar. */
export function replaceFromCloud(profiles: unknown[], deletedBuiltins: string[]): void {
  localStorage.setItem(DELETED_BUILTINS_KEY, JSON.stringify(deletedBuiltins));
  localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
  window.dispatchEvent(new Event(PROFILES_PULLED_EVENT));
}

/** Garante que os perfis fixos de marca existam, sem sobrescrever configurações já salvas. */
export function ensureBuiltinProfiles(list: MachineProfile[]): MachineProfile[] {
  const deleted = loadDeletedBuiltinIds();
  const next = [...list];
  for (const b of BUILTIN_PROFILES) {
    // Só o id fixo conta: outro perfil da mesma marca (ex.: "Mach Duo - MDF 18mm")
    // não impede a recriação do perfil permanente. Exceção: perfil fixo excluído
    // de propósito pelo usuário (tombstone) não volta mais.
    if (deleted.has(b.id)) continue;
    const existing = next.find((p) => p.id === b.id);
    if (!existing) next.unshift(emptyProfile(b.brand, b.id, b.name));
  }
  return next;
}

export function loadProfiles(): MachineProfile[] {
  try {
    const raw = localStorage.getItem(PROFILES_KEY);
    if (!raw) return ensureBuiltinProfiles([]);
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return ensureBuiltinProfiles([]);
    const valid = parsed.filter(
      (p): p is MachineProfile =>
        !!p && typeof p.id === "string" && typeof p.name === "string" && !!p.settings && Array.isArray(p.settings.tools),
    );
    return ensureBuiltinProfiles(valid);
  } catch {
    return ensureBuiltinProfiles([]);
  }
}

export function saveProfiles(list: MachineProfile[]): void {
  localStorage.setItem(PROFILES_KEY, JSON.stringify(ensureBuiltinProfiles(list)));
  notifyProfilesChanged();
}

export function profileFromSettings(name: string, cnc: CncSettings): MachineProfile {
  const { author: _author, ...settings } = cnc;
  return {
    id: `profile-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name,
    createdAt: new Date().toISOString(),
    settings: structuredClone(settings),
  };
}

/** Grava a configuração atual em um perfil existente (ex.: perfil fixo de marca). */
export function fillProfile(profile: MachineProfile, cnc: CncSettings): MachineProfile {
  const { author: _author, ...settings } = cnc;
  return { ...profile, settings: structuredClone(settings), empty: false };
}

/** Limpa apenas a configuração de um perfil permanente, mantendo o perfil. */
export function clearProfileSettings(profile: MachineProfile): MachineProfile {
  return { ...profile, settings: { tools: [] } as unknown as Omit<CncSettings, "author">, empty: true };
}

/** Renomeia um perfil, preservando id e configuração. */
export function renameProfile(profile: MachineProfile, name: string): MachineProfile {
  return { ...profile, name: name.trim() || profile.name };
}

/** Aplica somente dados do perfil selecionado, preservando o autor do projeto. */
export function applyProfile(profile: MachineProfile, current: CncSettings): CncSettings {
  // Perfil vazio começa isolado: nunca herda ferramentas ou pós de outra máquina.
  if (profile.empty) return { ...structuredClone(DEFAULT_CNC_SETTINGS), machineName: profile.name, sheetOrigin: profile.settings.sheetOrigin ?? "bl", author: current.author };
  // Perfis antigos não têm toolByLayer; garante o campo com padrão vazio.
  const s = structuredClone(profile.settings);
  return { ...structuredClone(DEFAULT_CNC_SETTINGS), ...s, toolFor: { ...DEFAULT_CNC_SETTINGS.toolFor, ...s.toolFor }, toolByLayer: s.toolByLayer ?? {}, hole35Mode: s.hole35Mode ?? "BORE", innerCutOffset: s.innerCutOffset ?? 3, sheetOrigin: s.sheetOrigin ?? "bl", author: current.author };
}
