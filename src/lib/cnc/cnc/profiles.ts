import type { CncSettings } from "./types";

/**
 * Perfis de máquina: salvos fora do projeto (localStorage próprio), para
 * reutilizar ferramentas, avanços, rotações e parâmetros em novos projetos.
 */

const PROFILES_KEY = "cnc-nest-pro:machine-profiles:v1";

export interface MachineProfile {
  id: string;
  name: string;
  createdAt: string;
  settings: Omit<CncSettings, "author">;
}

export function loadProfiles(): MachineProfile[] {
  try {
    const raw = localStorage.getItem(PROFILES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is MachineProfile =>
        !!p && typeof p.id === "string" && typeof p.name === "string" && !!p.settings && Array.isArray(p.settings.tools),
    );
  } catch {
    return [];
  }
}

export function saveProfiles(list: MachineProfile[]): void {
  localStorage.setItem(PROFILES_KEY, JSON.stringify(list));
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

/** Aplica um perfil sobre as configurações atuais, preservando o autor do projeto. */
export function applyProfile(profile: MachineProfile, current: CncSettings): CncSettings {
  // Perfis antigos não têm toolByLayer; garante o campo com padrão vazio.
  const s = structuredClone(profile.settings);
  return { ...s, toolByLayer: s.toolByLayer ?? {}, hole35Mode: s.hole35Mode ?? "BORE", innerCutOffset: s.innerCutOffset ?? 3, sheetOrigin: s.sheetOrigin ?? "bl", author: current.author };
}
