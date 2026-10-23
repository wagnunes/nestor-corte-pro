import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { parseF4g } from "./f4g-import";
import { addF4gSheetRow, dimsFromLabel, f4gGrain, mergeF4gWithSheet, parseF4gSheet, parseF4gSheetWorkbook } from "./f4g-sheet";

const f4g = readFileSync(new URL("./__fixtures__/219567.f4g", import.meta.url), "utf8");
const base = () => parseF4g(f4g, "219567.f4g").piece;
const row = (extra = "", value = "") => {
  const parsed = parseF4gSheet(`Material\tProgramName\tLength\tWidth\tQuantity\tAngle\tMirror\tLabelInfo4\tLabelInfo7${extra ? `\t${extra}` : ""}\nLORD ARAUCO15\t219567.f4g\t451\t314\t1\t2\t0\t31042-Lateral 15mm\tLam 4L${extra ? `\t${value}` : ""}`).get("219567");
  if (!parsed) throw new Error("Missing test row");
  return parsed;
};

describe("conferência aprofundada exclusiva Felder", () => {
  it("preserva número real do Excel mesmo formatado com separador de milhar", async () => {
    const sheet = XLSX.utils.aoa_to_sheet([["Título do lote"], ["Material", "ProgramName", "Length", "Width"], ["ITAPUA DURATEX15", "223969.f4g", 1234.567, 35.25]]);
    const cell = sheet["C3"];
    if (cell) cell.z = "#,##0.00";
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet, "Lote");
    const parsed = await parseF4gSheetWorkbook(XLSX.write(wb, { type: "array", bookType: "xlsx" }));
    expect(parsed.get("223969")?.length).toBe(1234.567);
    expect(parsed.get("223969")?.width).toBe(35.25);
  });
  it("lê decimais com vírgula nas três dimensões", () => {
    expect(dimsFromLabel("451,5×314,25×15,5")).toEqual([451.5, 314.25, 15.5]);
  });
  it("chaves explícitas prevalecem sobre posição LabelInfo", () => {
    const rows = parseF4gSheet('ProgramName\tLabelInfo1\tLabelInfo2\n101.f4g\tcliente="JOSI"\tprojeto="572934-Suíte Laura"');
    expect(rows.get("101")?.labels).toEqual({ cliente: "JOSI", projeto: "572934-Suíte Laura" });
  });
  it("valores sem chave são lidos em todos os dez LabelInfo", () => {
    expect(row().labels).toMatchObject({ peca: "31042-Lateral 15mm", obs: "Lam 4L" });
    expect(mergeF4gWithSheet(base(), row(), []).edgeBanding).toEqual({ top: true, bottom: true, left: true, right: true });
  });
  it("programas duplicados nunca sobrescrevem uma linha", () => {
    expect(() => parseF4gSheet("ProgramName\n101.f4g\n101.F4G")).toThrow(/duplicado/);
    const rows = new Map([["219567", row()]]);
    expect(() => addF4gSheetRow(rows, "219567", row())).toThrow(/duplicado/);
    expect(rows.size).toBe(1);
  });
  it("Angle 1 e 2 não inventam direção do veio", () => {
    expect(f4gGrain({ ...row(), angle: 1 }, "LORD ARAUCO15")).toBe("unknown");
    expect(f4gGrain({ ...row(), angle: 2 }, "LORD ARAUCO15")).toBe("unknown");
  });
  it("lista configurada reconhece materiais com veio", () => {
    expect(f4gGrain(row(), "ITAPUA DURATEX15", ["Itapuã"])).toBe("vertical");
    expect(f4gGrain(row("Veio", "sem veio"), "ITAPUA DURATEX15", ["Itapuã"])).toBe("none");
  });
  it("veio X gira dimensões, contorno, furos, fitas e pontos de pocket juntos", () => {
    const piece = base();
    piece.contour = [{ x: 0, y: 0 }, { x: 451, y: 0 }, { x: 451, y: 314 }];
    const operation = piece.operations[0];
    if (!operation) throw new Error("Missing operation");
    piece.operations = [{ ...operation, x: 20, y: 30, width: null, height: null, metadata: { points: "20,30 40,30 40,50" } }];
    const r = row("Veio", "X");
    r.labels["peca"] = "Base F0.45";
    const result = mergeF4gWithSheet(piece, r, []);
    expect([result.width, result.height, result.grainDirection]).toEqual([314, 451, "vertical"]);
    expect(result.contour?.[1]).toEqual({ x: 314, y: 451 });
    expect(result.operations[0]).toMatchObject({ x: 284, y: 20, metadata: { points: "284,20 284,40 264,40" } });
    expect(result.edgeTapes?.right).toBe("FITA LORD ARAUCO15 0,45");
  });
  it("mesma contagem em arestas diferentes gera divergência", () => {
    const r = row();
    r.labels["peca"] = "Base E0.45D0.45";
    r.labels["obs"] = "Lam 2C";
    const warnings: string[] = [];
    const result = mergeF4gWithSheet(base(), r, warnings);
    expect(result.edgeBanding).toEqual({ top: false, bottom: false, left: true, right: true });
    expect(warnings.some((w) => w.includes("fitas do nome"))).toBe(true);
  });
  it("medidas divergentes e Mirror não alteram coordenadas F4G", () => {
    const r = { ...row(), length: 314, width: 451, mirror: 1 };
    const piece = base();
    const warnings: string[] = [];
    const result = mergeF4gWithSheet(piece, r, warnings);
    expect([result.width, result.height]).toEqual([451, 314]);
    expect(result.operations).toBe(piece.operations);
    expect(warnings.some((w) => w.includes("Mirror=1"))).toBe(true);
  });
  it("quantidade fracionária não é arredondada silenciosamente", () => {
    const r = { ...row(), quantity: 1.5 };
    const warnings: string[] = [];
    expect(mergeF4gWithSheet(base(), r, warnings).quantity).toBe(1);
    expect(warnings.some((w) => w.includes("quantidade inválida"))).toBe(true);
  });
  it("Material prevalece sobre chapa divergente sem inventar correspondência", () => {
    const r = row();
    r.labels["chapa"] = "ITAPUA DURATEX15.5mm";
    const warnings: string[] = [];
    expect(mergeF4gWithSheet(base(), r, warnings).material).toBe("LORD ARAUCO15");
    expect(warnings.some((w) => w.includes("difere da chapa da etiqueta"))).toBe(true);
  });
  it("espessura do F4G prevalece sobre os 15,5 mm da planilha", () => {
    const r = row();
    r.labels["chapa"] = "LORD ARAUCO15.5mm";
    r.labels["dimensao"] = "451x314x15";
    expect(mergeF4gWithSheet(base(), r, []).thickness).toBe(15);
  });
  it("detecta a divergência real 1507 versus 2700 do programa 210561", () => {
    const r = { ...row(), program: "210561.f4g", length: 1507, width: 150 };
    r.labels["dimensao"] = "2700x150x18";
    const warnings: string[] = [];
    const result = mergeF4gWithSheet({ ...base(), width: 1507, height: 150, thickness: 18 }, r, warnings);
    expect([result.width, result.height]).toEqual([1507, 150]);
    expect(warnings.some((w) => w.includes("2700×150") && w.includes("1507×150"))).toBe(true);
  });
  it("S/ Lam explícito limpa fitas e uma notação inválida não aplica quatro lados", () => {
    const r = row();
    r.labels["obs"] = "S/ Lam";
    const piece = base();
    piece.edgeBanding.top = true;
    expect(mergeF4gWithSheet(piece, r, []).edgeBanding).toEqual({ top: false, bottom: false, left: false, right: false });
    r.labels["obs"] = "Lam 9L";
    expect(mergeF4gWithSheet(base(), r, []).edgeBanding).toEqual({ top: false, bottom: false, left: false, right: false });
  });
});