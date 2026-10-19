import { describe, expect, it } from "vitest";
import { encodeStoredOffcutId, parseStoredOffcutId } from "./offcut-id-barcode";
import { labelSvg, type LabelData } from "./labels";

const one = "6ff249eb-1616-43e5-b11c-d679081fc273";
const two = "8ab249eb-1616-43e5-b11c-d679081fc273";

function stockedLabel(id: string): LabelData {
  return {
    key: id, offcutId: id, code: "SOBRA", client: "", project: "Estoque",
    module: "SOBRA", piece: "SOBRA",
    length: 1579, width: 780, thickness: 25, material: "Jequitibá Trend 25mm",
    sheetLabel: "Estoque", instanceLabel: "SOBRA",
    banding: { top: false, bottom: false, left: false, right: false },
    grain: "none", operations: [], contour: null,
  };
}

describe("baixa automatica de sobra por ID único", () => {
  it("usa somente ASCII sem acentos nem hifens no UUID", () => {
    const barcode = encodeStoredOffcutId(one);
    expect(barcode).toBe("SBR16FF249EB161643E5B11CD679081FC273");
    expect(parseStoredOffcutId(barcode + "\r\n")).toBe(one);
  });

  it("duas sobras identicas em dimensoes mantem codigos unicos", () => {
    expect(encodeStoredOffcutId(one)).not.toBe(encodeStoredOffcutId(two));
    expect(labelSvg(stockedLabel(one))).toContain(`data-barcode="${encodeStoredOffcutId(one)}"`);
    expect(labelSvg(stockedLabel(two))).toContain(`data-barcode="${encodeStoredOffcutId(two)}"`);
  });

  it("etiquetas antigas com medidas nao podem dar baixa por engano", () => {
    expect(parseStoredOffcutId("1579-780-25-JEQUITIBA TREND")).toBeNull();
    expect(parseStoredOffcutId("1579=780=25=jEQU~T~BA TRE")).toBeNull();
    expect(parseStoredOffcutId("S01011579780")).toBeNull();
    expect(parseStoredOffcutId("SBR1INEXISTENTE")).toBeNull();
  });

  it("etiqueta de estoque identifica o ID e preserva o material legivel", () => {
    const svg = labelSvg(stockedLabel(one));
    expect(svg).toContain(`data-barcode="${encodeStoredOffcutId(one)}"`);
    expect(svg).toContain("Jequitibá Trend 25mm");
    expect(svg).toContain("1579 × 780 mm");
  });

  it("etiquetas preliminares continuam com dimensoes sem inventar UUID", () => {
    const { offcutId: _id, ...draft } = stockedLabel(one);
    const svg = labelSvg(draft);
    expect(svg).toContain('data-barcode="1579-780-25-JEQUITIBA TREND"');
    expect(svg).not.toContain("SBR1");
  });

  it("rejeita ID malformado antes de imprimir", () => {
    expect(() => encodeStoredOffcutId("material-id")).toThrow(/inválido/);
  });
});
