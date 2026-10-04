import { beforeEach, describe, expect, it } from "vitest";
import {
  applyProfile,
  BUILTIN_PROFILES,
  clearProfileSettings,
  ensureBuiltinProfiles,
  fillProfile,
  loadProfiles,
  markBuiltinDeleted,
  profileFromSettings,
  renameProfile,
  saveProfiles,
  type MachineProfile,
} from "./profiles";
import { DEFAULT_CNC_SETTINGS, type CncSettings } from "./types";

const baseSettings = { tools: [{ id: "t1" }], safeZ: 30, throughOvercut: 2 } as unknown as CncSettings;

// Stub mínimo de localStorage para ambiente de teste.
const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as Record<string, unknown>)["localStorage"] = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
});

describe("perfis permanentes de máquina", () => {
  it("sempre inclui os perfis fixos Raizen e Mach Duo, mesmo sem nada salvo", () => {
    const list = loadProfiles();
    for (const b of BUILTIN_PROFILES) {
      const p = list.find((x) => x.id === b.id);
      expect(p, b.id).toBeDefined();
      expect(p!.builtin).toBe(true);
      expect(p!.empty).toBe(true);
    }
  });

  it("não sobrescreve configuração já salva ao garantir os perfis fixos", () => {
    const filled = fillProfile(
      ensureBuiltinProfiles([]).find((p) => p.id === "builtin-raizen")!,
      baseSettings,
    );
    const list = ensureBuiltinProfiles([filled]);
    const raizen = list.find((p) => p.id === "builtin-raizen")!;
    expect(raizen.empty).toBe(false);
    expect(raizen.settings.tools).toHaveLength(1);
  });

  it("limpar configuração mantém o perfil permanente, apenas vazio", () => {
    const filled = fillProfile(
      ensureBuiltinProfiles([]).find((p) => p.id === "builtin-mach")!,
      baseSettings,
    );
    const cleared = clearProfileSettings(filled);
    expect(cleared.id).toBe("builtin-mach");
    expect(cleared.builtin).toBe(true);
    expect(cleared.empty).toBe(true);
    expect(cleared.settings.tools).toHaveLength(0);
  });

  it("permite vários perfis da mesma marca convivendo", () => {
    const extra1: MachineProfile = { ...profileFromSettings("Raizen MDF 15mm", baseSettings) };
    const extra2: MachineProfile = { ...profileFromSettings("Raizen MDF 18mm", baseSettings) };
    saveProfiles([extra1, extra2]);
    const list = loadProfiles();
    expect(list.filter((p) => p.name.startsWith("Raizen") || p.brand === "raizen").length).toBeGreaterThanOrEqual(3);
    expect(list.find((p) => p.id === "builtin-raizen")).toBeDefined();
  });

  it("saveProfiles recria os fixos se faltarem", () => {
    saveProfiles([profileFromSettings("Perfil comum", baseSettings)]);
    const list = loadProfiles();
    expect(list.find((p) => p.id === "builtin-raizen")).toBeDefined();
    expect(list.find((p) => p.id === "builtin-mach")).toBeDefined();
    expect(list.find((p) => p.name === "Perfil comum")).toBeDefined();
  });

  it("recria o perfil fixo excluído mesmo havendo outro perfil da mesma marca", () => {
    const extra: MachineProfile = {
      ...profileFromSettings("Mach Duo - MDF 18mm", baseSettings),
      builtin: true,
      brand: "mach",
    };
    saveProfiles([extra]);
    const list = loadProfiles();
    expect(list.find((p) => p.id === "builtin-mach")).toBeDefined();
    expect(list.find((p) => p.name === "Mach Duo - MDF 18mm")).toBeDefined();
  });

  it("salvar alterações grava no mesmo perfil, preservando id e nome", () => {
    const original = fillProfile(
      ensureBuiltinProfiles([]).find((p) => p.id === "builtin-raizen")!,
      baseSettings,
    );
    saveProfiles([original]);
    const edited = fillProfile(original, {
      ...baseSettings,
      tools: [{ id: "t1" }, { id: "t2" }],
      safeZ: 45,
    } as unknown as CncSettings);
    saveProfiles(loadProfiles().map((p) => (p.id === original.id ? edited : p)));
    const list = loadProfiles();
    const saved = list.find((p) => p.id === "builtin-raizen")!;
    expect(saved.name).toBe("RAIZEN MACHINE");
    expect(saved.settings.tools).toHaveLength(2);
    expect(saved.settings.safeZ).toBe(45);
    expect(saved.empty).toBe(false);
    expect(list.filter((p) => p.id === "builtin-raizen")).toHaveLength(1);
  });

  it("perfil fixo excluído não é recriado automaticamente", () => {
    markBuiltinDeleted("builtin-raizen");
    saveProfiles([profileFromSettings("Perfil comum", baseSettings)]);
    const list = loadProfiles();
    expect(list.find((p) => p.id === "builtin-raizen")).toBeUndefined();
    expect(list.find((p) => p.id === "builtin-mach")).toBeDefined();
    expect(list.find((p) => p.name === "Perfil comum")).toBeDefined();
  });

  it("renomear preserva id e configuração do perfil", () => {
    const filled = fillProfile(
      ensureBuiltinProfiles([]).find((p) => p.id === "builtin-mach")!,
      baseSettings,
    );
    const renamed = renameProfile(filled, "Mach Duo Router 01");
    expect(renamed.id).toBe("builtin-mach");
    expect(renamed.name).toBe("Mach Duo Router 01");
    expect(renamed.settings.tools).toHaveLength(1);
    expect(renameProfile(filled, "   ").name).toBe("MACH DUO");
  });

  it("selecionar perfil vazio não herda configuração de outra máquina", () => {
    const empty = ensureBuiltinProfiles([]).find((p) => p.id === "builtin-etools")!;
    const current = { ...baseSettings, author: "Wagner" } as unknown as CncSettings;
    const selected = applyProfile(empty, current);
    expect(selected.machineName).toBe("ETOOLS");
    expect(selected.tools).toEqual([]);
    expect(selected.safeZ).toBe(DEFAULT_CNC_SETTINGS.safeZ);
    expect(selected.author).toBe("Wagner");
  });

  it("alterna entre máquinas com parâmetros, pós e ferramentas isolados", () => {
    const a = profileFromSettings("Máquina A", { ...DEFAULT_CNC_SETTINGS, machineName: "Máquina A", safeZ: 44, sheetOrigin: "tr", customPosts: [{ id: "post-a", name: "A", extension: "tap", source: "A" }], activePostId: "post-a", tools: [{ number: 1 }] } as CncSettings);
    const b = profileFromSettings("Máquina B", { ...DEFAULT_CNC_SETTINGS, machineName: "Máquina B", safeZ: 22, sheetOrigin: "bl", tools: [{ number: 2 }] } as CncSettings);
    const current = { ...DEFAULT_CNC_SETTINGS, author: "Operador" };
    const inA = applyProfile(a, current);
    const inB = applyProfile(b, inA);
    expect(inB).toMatchObject({ machineName: "Máquina B", safeZ: 22, sheetOrigin: "bl", author: "Operador" });
    expect(inB.activePostId).toBeUndefined();
    expect(inB.customPosts).toBeUndefined();
    expect(inB.tools[0]?.number).toBe(2);
    expect(applyProfile(a, inB).tools[0]?.number).toBe(1);
  });

  it("salva alterações no perfil selecionado sem modificar o outro", () => {
    const a = profileFromSettings("A", { ...DEFAULT_CNC_SETTINGS, tools: [{ number: 1 }] } as CncSettings);
    const b = profileFromSettings("B", { ...DEFAULT_CNC_SETTINGS, tools: [{ number: 2 }] } as CncSettings);
    const edited = fillProfile(a, { ...applyProfile(a, DEFAULT_CNC_SETTINGS), safeZ: 51, tools: [{ number: 7 }] } as CncSettings);
    saveProfiles([edited, b]);
    const restored = loadProfiles();
    expect(restored.find((p) => p.id === a.id)?.settings).toMatchObject({ safeZ: 51, tools: [{ number: 7 }] });
    expect(restored.find((p) => p.id === b.id)?.settings.tools).toEqual([{ number: 2 }]);
  });
});
