import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const importPanel = readFileSync(new URL("../components/cnc/ImportPanel.tsx", import.meta.url), "utf8");
const toolchain = readFileSync(new URL("../components/cnc/FelderToolchainPanel.tsx", import.meta.url), "utf8");
const dropzone = readFileSync(new URL("../components/cnc/import-dropzone.tsx", import.meta.url), "utf8");
const settings = readFileSync(new URL("../routes/_authenticated/configuracoes.tsx", import.meta.url), "utf8");

const TITLES = [
  "Ferramentas Felder (toolbox.json / catálogo Tools.sqlite convertido)",
  "Outfit Felder (auditoria JSON)",
  "Resultado F4Nest (.F4NPres)",
];

describe("Ferramentas e auditoria Felder na aba Configurações", () => {
  it("os três importadores Felder saem da tela de importação", () => {
    for (const title of TITLES) expect(importPanel).not.toContain(title);
    expect(importPanel).not.toContain("toolboxAudit");
    expect(importPanel).not.toContain("outfitAudit");
    expect(importPanel).not.toContain("f4NestAudit");
    expect(importPanel).not.toContain("threeMmProposal");
  });

  it("os três importadores Felder estão no painel da aba Configurações", () => {
    for (const title of TITLES) expect(toolchain).toContain(title);
    expect(toolchain).toContain("handleFormat4ToolboxFile");
    expect(toolchain).toContain("handleFormat4OutfitFile");
    expect(toolchain).toContain("handleF4NestResultFile");
  });

  it("as auditorias correspondentes acompanham o painel", () => {
    for (const id of ["felder-outfit-audit", "felder-toolbox-audit", "f4nest-audit",
      "baixar-perfil-broca-3mm", "proposta-broca-3mm"]) {
      expect(toolchain).toContain(`data-testid="${id}"`);
      expect(importPanel).not.toContain(id);
    }
  });

  it("a aba Configurações monta o painel", () => {
    expect(settings).toContain("<FelderToolchainPanel />");
  });

  it("nada aqui libera execução física", () => {
    expect(toolchain).toContain("não libera ferramenta fisicamente na H100");
    expect(toolchain).toContain("NÃO importar diretamente na máquina");
    expect(toolchain).toContain("Apenas leitura de resultados");
  });

  it("a zona de arrastar é compartilhada, sem duplicar o visual", () => {
    expect(dropzone).toContain("export function DropZone");
    expect(importPanel).toContain('import { DropZone } from "@/components/cnc/import-dropzone"');
    expect(toolchain).toContain('import { DropZone } from "@/components/cnc/import-dropzone"');
    expect(importPanel).not.toContain("function DropZone(");
  });
});
