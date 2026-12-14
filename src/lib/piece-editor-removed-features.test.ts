import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const editor = readFileSync(
  new URL("../routes/_authenticated/pecas_.editar.$pieceId.tsx", import.meta.url),
  "utf8",
);
const panel = readFileSync(
  new URL("../components/cnc/DxfContourImport.tsx", import.meta.url),
  "utf8",
);

// Barras e painéis removidos a pedido do usuário (14/12/2026).
const REMOVED = [
  "Editor gráfico",
  "Selecionar / mover",
  "+ Furo no desenho",
  "+ Rasgo no desenho",
  "Malha 32 mm",
  "Biblioteca de usinagens",
  "Gabaritos paramétricos",
  "operation-pattern-library",
  "piece-parametric-anchors",
  "supabase",
];

// O que a tela continua oferecendo.
const KEPT = [
  "Duplicar peça",
  "Exportar DXF da peça",
  "Ações sobre as usinagens selecionadas",
  "Duplicar seleção",
  "Mover seleção",
  "Padrão linear",
];

describe("editor de peça sem editor gráfico, biblioteca de usinagens e gabaritos paramétricos", () => {
  it("remove a barra do editor gráfico", () => {
    for (const label of ["Editor gráfico", "Selecionar / mover", "+ Furo no desenho", "+ Rasgo no desenho", "Malha 32 mm"]) {
      expect(editor).not.toContain(label);
    }
    expect(editor).not.toContain("graphic={");
  });

  it("remove a biblioteca de usinagens e os gabaritos paramétricos", () => {
    expect(editor).not.toContain("Biblioteca de usinagens");
    expect(editor).not.toContain("Gabaritos paramétricos");
    expect(editor).not.toContain("operation-pattern-library");
    expect(editor).not.toContain("piece-parametric-anchors");
    expect(editor).not.toContain("supabase");
  });

  it("mantém os comandos de peça e as ações sobre a seleção", () => {
    for (const label of KEPT) expect(editor).toContain(label);
  });

  it("mantém a importação de contornos DXF no painel de operações", () => {
    expect(panel).toContain("Importar DXF de contornos");
  });

  it("não deixa nenhuma das remoções voltar por engano", () => {
    for (const label of REMOVED) expect(editor).not.toContain(label);
  });
});
