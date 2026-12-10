import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const cnc = readFileSync(new URL("../routes/_authenticated/cnc.tsx", import.meta.url), "utf8");
const simulation = readFileSync(new URL("../components/cnc/ToolpathSimulation.tsx", import.meta.url), "utf8");

describe("Indicação da máquina da exportação na barra do console", () => {
  it("a indicação fica na barra do console, entre o título e as ações de exportação", () => {
    const title = cnc.indexOf("Console de simulação CNC");
    const badge = cnc.indexOf("Máquina da exportação");
    const exportTap = cnc.indexOf("EXPORTAR TAP");

    expect(title).toBeGreaterThan(-1);
    expect(badge).toBeGreaterThan(-1);
    expect(exportTap).toBeGreaterThan(-1);
    expect(badge).toBeGreaterThan(title);
    expect(badge).toBeLessThan(exportTap);
  });

  it("a indicação é centralizada na barra", () => {
    const label = cnc.indexOf("Máquina usada para exportar");
    const badge = cnc.indexOf("Máquina da exportação");
    expect(label).toBeGreaterThan(-1);
    expect(badge).toBeGreaterThan(label);
    expect(cnc.slice(label, badge)).toContain("mx-auto");
  });

  it("a indicação sai do canto inferior direito do visor", () => {
    expect(simulation).not.toContain("Máquina da exportação");
    expect(simulation).not.toContain("bottom-3 right-3");
    expect(cnc).not.toContain("machine={activeProfile");
  });

  it("a indicação mostra o nome e o logotipo do perfil ativo", () => {
    expect(cnc).toContain("exportMachine.name");
    expect(cnc).toContain("exportMachine.logo");
    expect(cnc).toContain("Nenhuma máquina selecionada");
  });
});
