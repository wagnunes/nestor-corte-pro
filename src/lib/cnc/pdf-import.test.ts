import { describe, expect, it } from "vitest";
import { isDrawerSideName, isPdfPieceList, parsePdfPieceList, parsePieceRow } from "./pdf-import";
import { applyImportedSheet } from "./import-sheet";
import { defaultProject } from "./demo";
import { runNesting } from "./nesting";
import { generateFullPlanDxf } from "./dxf";

/**
 * Linhas reais produzidas pela extração OCR dos PDFs do cliente.
 * O sufixo @FB=<traços Compr.>,<traços Largura> é o resultado da leitura
 * profunda dos sublinhados (marcas de fita de borda).
 */
const BRANCO_TX = [
  "Material: MDF Branco tx  Espessura: 15 mm",
  "Cliente: BETOI",
  "Item Compr. Largura Qtde Rotação Descrição",
  "1. 1450 552 3 Sim Lateral @FB=1,1",
  "2. 500 130 8 Não Lateral de gaveta @FB=2,0",
  "3. 800 350 4 Sim Porta @FB=2,2",
];

const TESTE = [
  "Chapa: MDP Carvalho  Esp.: 18 mm",
  "Item Compr. Largura Qtde",
  "1. 540 1982 2",
  "2. 695 852 1",
  "3. 750 550 4",
];

describe("importação de lista de corte em PDF", () => {
  it("reconhece o formato das duas listas reais", () => {
    expect(isPdfPieceList(BRANCO_TX)).toBe(true);
    expect(isPdfPieceList(TESTE)).toBe(true);
  });

  it("lê exatamente as dimensões impressas em branco_tx (sem medidas fantasma)", () => {
    const res = parsePdfPieceList(BRANCO_TX, "branco_tx.pdf");
    expect(res.pieces.map((p) => [p.width, p.height, p.quantity])).toEqual([
      [1450, 552, 3],
      [500, 130, 8],
      [800, 350, 4],
    ]);
    // nenhuma dimensão pode ter surgido de marca de fita (ex.: 800 -> 2800)
    const dims = res.pieces.flatMap((p) => [p.width, p.height]);
    expect(dims.some((d) => d !== null && d > 1500)).toBe(false);
  });

  it("aplica a espessura do cabeçalho em todas as peças e na chapa", () => {
    const res = parsePdfPieceList(BRANCO_TX, "branco_tx.pdf");
    expect(res.sheet.thickness).toBe(15);
    expect(res.pieces.every((p) => p.thickness === 15)).toBe(true);
    expect(res.environment).toContain("MDF Branco tx");

    const t = parsePdfPieceList(TESTE, "teste.pdf");
    expect(t.sheet.thickness).toBe(18);
    expect(t.pieces.every((p) => p.thickness === 18)).toBe(true);
  });

  it("propaga espessura e material para as configurações mesmo sem tamanho de chapa", () => {
    const project = defaultProject();
    const res = parsePdfPieceList(BRANCO_TX, "branco_tx.pdf");
    const settings = applyImportedSheet(project.settings, res.sheet, res.pieces[0]!.material);
    expect(settings.sheet.thickness).toBe(15);
    expect(settings.sheet.material).toBe("MDF Branco tx");
    // dimensões preservadas (PDF não informa tamanho de chapa)
    expect(settings.sheet.width).toBe(1840);
    expect(settings.sheet.height).toBe(2740);
  });

  it("não sobrescreve espessura/material quando a importação não informa", () => {
    const project = defaultProject();
    const settings = applyImportedSheet(project.settings, { width: null, height: null, thickness: null }, "NÃO INFORMADO");
    expect(settings.sheet.thickness).toBe(18);
    expect(settings.sheet.material).toBe("MDF");
  });

  it("mapeia sublinhados em fita de borda (1 traço = 1 face, 2 traços = ambas)", () => {
    const res = parsePdfPieceList(BRANCO_TX, "branco_tx.pdf");
    expect(res.pieces[0]!.edgeBanding).toEqual({ top: true, bottom: false, left: true, right: false });
    expect(res.pieces[1]!.edgeBanding).toEqual({ top: true, bottom: true, left: false, right: false });
    expect(res.pieces[2]!.edgeBanding).toEqual({ top: true, bottom: true, left: true, right: true });
  });

  it("aplica as regras de fabricação de porta e lateral de gaveta", () => {
    const res = parsePdfPieceList(BRANCO_TX, "branco_tx.pdf");
    const porta = res.pieces.find((p) => /porta/i.test(p.name))!;
    expect(porta.operations.filter((o) => o.diameter === 35)).toHaveLength(2);
    const gaveta = res.pieces.find((p) => /gaveta/i.test(p.name))!;
    expect(gaveta.operations.some((o) => o.depth === 8 && (o.width === 7 || o.height === 7))).toBe(true);
  });

  describe("marcas de fita e ruído nunca se tornam dimensões", () => {
    const naoPecas = [
      "____ ____",
      "= = =  = = =",
      "____1450____ ____552____",
      "Material: MDF Branco tx",
      "Item Compr. Largura Qtde Rotação",
      "Espessura: 15 mm",
      "Total: 15 peças",
      "1 2 3",
      "Página 1 de 1",
    ];
    for (const line of naoPecas)
      it(`descarta "${line}"`, () => {
        expect(parsePieceRow(line)).toBeNull();
      });

    it("ignora essas linhas na leitura completa", () => {
      const res = parsePdfPieceList([...BRANCO_TX, ...naoPecas], "branco_tx.pdf");
      expect(res.pieces).toHaveLength(3);
    });
  });

  it("lê material e espessura do cabeçalho SketchCut (valores acima dos rótulos)", () => {
    const res = parsePdfPieceList(
      [
        "beige_matt     15 mm          SketchCut",
        "Ordem:      Data:      Data Conclusão:",
        "Material:                Espessura:",
        "#  Compr.  Largura  Quant.  Rotação  Nome",
        "1.  2480  1300  1  Sim",
        "2.  2480  800  1  Sim",
      ],
      "peças_falta_beige_matt3.pdf",
    );
    expect(res.pieces).toHaveLength(2);
    expect(res.pieces.every((p) => p.material === "beige_matt" && p.thickness === 15)).toBe(true);
    expect(res.sheet.thickness).toBe(15);
  });
});

describe("exportação DXF das peças importadas", () => {
  it("gera DXF R12 em mm, escala 1:1, sem valores inválidos", () => {
    const project = defaultProject();
    const res = parsePdfPieceList(BRANCO_TX, "branco_tx.pdf");
    const settings = applyImportedSheet(project.settings, res.sheet, res.pieces[0]!.material);
    const nesting = runNesting(res.pieces, settings);
    expect(nesting.sheets.length).toBeGreaterThan(0);

    const dxf = generateFullPlanDxf(nesting.sheets, res.pieces, settings);
    expect(dxf).toContain("AC1009");
    expect(dxf).toMatch(/\$INSUNITS\r?\n\s*70\r?\n\s*4/);
    expect(dxf.trimEnd().endsWith("EOF")).toBe(true);
    expect(dxf).not.toMatch(/NaN|Infinity|undefined/);
  });
});

describe("identificação de \"Lateral de gaveta\"", () => {
  const positivos = [
    "Lateral de gaveta",
    "LATERAL DE GAVETA",
    "Laterais de gaveta",
    "LAT. GAVETA",
    "Lat Esq Gaveta",
    "Lateral gaveta 500",
    "Gaveta - lateral",
    "LATERAL GAVETÃO",
    "lateral de gav.",
    "Latera1 de gaveta",
    "LATERAL  DE   GAVETA",
    "Lat. Dir. Gav.",
  ];
  for (const n of positivos)
    it(`reconhece "${n}"`, () => expect(isDrawerSideName(n)).toBe(true));

  const negativos = ["Fundo de gaveta", "Frente gaveta", "Lateral", "Lateral de armário", "Porta", "NÃO INFORMADO"];
  for (const n of negativos)
    it(`não confunde "${n}"`, () => expect(isDrawerSideName(n)).toBe(false));

  it("aplica o rasgo mesmo com nome abreviado e medida fora do padrão", () => {
    const res = parsePdfPieceList(
      ["Material: MDF Branco tx  Espessura: 15 mm", "Item Compr. Largura Qtde", "1. 498 130 4 LAT. GAV."],
      "x.pdf",
    );
    const op = res.pieces[0]!.operations[0]!;
    expect(op.depth).toBe(8);
    expect(op.width).toBe(498);
    expect(op.height).toBe(7);
  });
});
