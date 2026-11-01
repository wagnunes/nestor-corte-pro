import { describe, expect, it } from "vitest";
import { WORKSPACE_GROUPS, WORKSPACE_PRIMARY, workspaceActive } from "./workspace-navigation";

describe("Enterprise Workspace navigation", () => {
  it("keeps every existing manufacturing and management module accessible exactly once", () => {
    const all = [...WORKSPACE_PRIMARY, ...WORKSPACE_GROUPS.flatMap((group) => group.items)];
    const routes = all.map((item) => item.to);
    expect(new Set(routes).size).toBe(routes.length);
    expect(routes).toEqual(expect.arrayContaining([
      "/", "/pecas", "/operacoes", "/ambiente-3d", "/nesting", "/chapas",
      "/estoque", "/producao", "/nestor-producao", "/texturas", "/plano-corte",
      "/dxf", "/cnc", "/etiquetas", "/relatorios", "/orcamento",
      "/maquinas", "/configuracoes",
    ]));
    expect(all.every((item) => item.label.length > 0 && !!item.icon)).toBe(true);
  });

  it("identifies the active module without selecting unrelated route prefixes", () => {
    expect(workspaceActive("/", "/")).toBe(true);
    expect(workspaceActive("/nesting", "/nesting")).toBe(true);
    expect(workspaceActive("/nesting/sheet/1", "/nesting")).toBe(true);
    expect(workspaceActive("/nestor-producao", "/producao")).toBe(false);
    expect(workspaceActive("/producao", "/nestor-producao")).toBe(false);
    expect(workspaceActive("/pecas", "/")).toBe(false);
  });

  it("keeps high-frequency manufacturing steps visible in order", () => {
    expect(WORKSPACE_PRIMARY.map((item) => item.to)).toEqual([
      "/", "/pecas", "/nesting", "/plano-corte", "/cnc", "/etiquetas", "/nestor-producao",
    ]);
  });
});
