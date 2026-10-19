import { describe, expect, it } from "vitest";
import { encodeOffcutBarcode, parseOffcutBarcode } from "./offcut-barcode";

describe("Leitura da etiqueta SOBRA no estoque", () => {
  it("gera Code 128-B ASCII estável sem duplicar a espessura no material", () => {
    expect(encodeOffcutBarcode({
      width: 1579, height: 780, thickness: 25, material: "Jequitibá Trend 25mm",
    })).toBe("1579-780-25-JEQUITIBA TREND");
  });

  it("interpreta o código com = de leitor configurado para outro teclado", () => {
    expect(parseOffcutBarcode("1579=780=25=JEQUITIBA TREND", ["Jequitibá Trend 25mm"]))
      .toMatchObject({
        width: 1579, height: 780, thickness: 25,
        material: "Jequitibá Trend 25mm", recognizedMaterial: true, materialNeedsReview: false,
      });
  });

  it("interpreta a etiqueta anterior que inclui espessura no final do nome", () => {
    expect(parseOffcutBarcode("1579-780-25-JEQUITIBA TREND 25mm", ["Jequitibá Trend 25mm"]))
      .toMatchObject({ material: "Jequitibá Trend 25mm", recognizedMaterial: true });
  });

  it("extrai apenas as medidas se o leitor devolveu caracteres corrompidos no material", () => {
    const read = parseOffcutBarcode("1579=780=25=jEQU~T~BA TRE", ["Jequitibá Trend 25mm"]);
    expect(read).toMatchObject({
      width: 1579, height: 780, thickness: 25, scannedMaterial: "jEQU~T~BA TRE",
      material: "", recognizedMaterial: false, materialNeedsReview: true,
    });
  });

  it("rejeita código de outra finalidade, medidas negativas e dimensões absurdas", () => {
    expect(parseOffcutBarcode("S01011579780")).toBeNull();
    expect(parseOffcutBarcode("0-780-25-MDF")).toBeNull();
    expect(parseOffcutBarcode("20000-780-25-MDF")).toBeNull();
    expect(parseOffcutBarcode("1579-780-250-MDF")).toBeNull();
  });

  it("não tenta adivinhar material desconhecido, mas permite revisão manual", () => {
    const p = parseOffcutBarcode("1579-780-25-MDF PRETO", ["Jequitibá Trend 25mm"]);
    expect(p).toMatchObject({
      material: "MDF PRETO", recognizedMaterial: false, materialNeedsReview: true,
    });
  });

  it("ignora diferenças de caixa, acento e separadores na equivalência exata", () => {
    const p = parseOffcutBarcode("1579=780=25=jequitiba-trend", ["Jequitibá Trend 25mm"]);
    expect(p?.material).toBe("Jequitibá Trend 25mm");
    expect(p?.recognizedMaterial).toBe(true);
  });
});
