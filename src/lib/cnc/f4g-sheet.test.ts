import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseF4g } from "./f4g-import";
import { mergeF4gWithSheet, parseF4gSheet } from "./f4g-sheet";

const sheet = readFileSync(new URL("./__fixtures__/lote-felder.xls", import.meta.url), "utf8");
const f4g = readFileSync(new URL("./__fixtures__/219567.f4g", import.meta.url), "utf8");

describe("restrição de veio exclusiva do importador Felder F4G", () => {
  const base = parseF4g(f4g, "219567.f4g").piece;
  const row = parseF4gSheet(sheet).get("219567")!;
  it("Angle=1 orienta comprimento X no sentido vertical da chapa", () => {
    const result = mergeF4gWithSheet(base, { ...row, angle: 1 }, []);
    expect(result.rotationLocked).toBe(true);
    expect(result.grainDirection).toBe("vertical");
    expect(result.width).toBe(base.height);
    expect(result.height).toBe(base.width);
    expect(result.operations).toHaveLength(base.operations.length);
  });
  it("Angle=2 não bloqueia rotação sem outra regra de veio", () => {
    const result = mergeF4gWithSheet(base, { ...row, angle: 2 }, []);
    expect(result.rotationLocked).toBe(false);
  });
  it("Angle ausente mantém o comportamento anterior", () => {
    const result = mergeF4gWithSheet(base, { ...row, angle: null }, []);
    expect(result.rotationLocked).toBe(base.rotationLocked);
  });
});

describe("planilha de lote Felder", () => {
  it("LabelInfo1 e LabelInfo2 reconhecem projeto e cliente na planilha textual", () => {
    const rows = parseF4gSheet(sheet);
    const row = rows.get("219567")!;
    expect(row.labels["projeto"]).toBe("576932-Mesa Noite Ripada");
    expect(row.labels["cliente"]).toBe("Carlos Bordin");
  });

  it("aceita valores diretos nas colunas LabelInfo1 e LabelInfo2", () => {
    const rows = parseF4gSheet("ProgramName\tLabelInfo1\tLabelInfo2\n101.f4g\tProjeto 2026\tMarcenaria Modelo");
    expect(rows.get("101")?.labels).toMatchObject({ projeto: "Projeto 2026", cliente: "Marcenaria Modelo" });
  });


  it("lê 16 linhas e liga ao .f4g", () => {
    const rows = parseF4gSheet(sheet);
    expect(rows.size).toBe(16);
    const row = rows.get("219567")!;
    expect(row.labels["cliente"]).toBe("Carlos Bordin");
    const warnings: string[] = [];
    const p = mergeF4gWithSheet(parseF4g(f4g, "219567.f4g").piece, row, warnings);
    expect(p).toMatchObject({ material: "BRANCO15", name: "1198750-Lateral Dir F0.45T0.45", width: 451, height: 314, quantity: 1 });
    expect(p.module?.number).toBe("2");
    expect(p.operations).toHaveLength(7);
    // chapa="BRANCO15.5mm" (15,5) difere do .f4g (t=15): avisa e mantém a do .f4g.
    expect(p.thickness).toBe(15);
    expect(warnings.filter((warning) => warning.includes("espessura da chapa"))).toHaveLength(1);
  });
});

import { thicknessFromChapa, dimsFromLabel } from "./f4g-sheet";
describe("campos chapa e dimensao da planilha", () => {
  it("lê espessura do campo chapa", () => {
    expect(thicknessFromChapa("BRANCO15.5mm")).toBe(15.5);
    expect(thicknessFromChapa("BETON MATT ARAUCO18.5mm")).toBe(18.5);
    expect(thicknessFromChapa("MDF 18mm")).toBe(18);
    expect(thicknessFromChapa("BRANCO")).toBeNull();
    expect(thicknessFromChapa(null)).toBeNull();
  });
  it("lê dimensão da etiqueta", () => {
    expect(dimsFromLabel("451x314x15")).toEqual([451, 314, 15]);
    expect(dimsFromLabel("2385x80x18")).toEqual([2385, 80, 18]);
    expect(dimsFromLabel("sem medida")).toBeNull();
  });
  it("preenche espessura quando o .f4g não traz", () => {
    const row = parseF4gSheet(sheet).get("219567")!;
    const base = { ...parseF4g(f4g, "219567.f4g").piece, thickness: null };
    const p = mergeF4gWithSheet(base, row, []);
    expect(p.thickness).toBe(15.5);
  });
});

import { readFileSync as readXls } from "node:fs";
import { parseF4gSheetWorkbook as parseWb } from "./f4g-sheet";
import { it as itXls, expect as expectXls } from "vitest";
itXls("lê planilha Excel binária (.xls) do lote", async () => {
  const rows = await parseWb(new Uint8Array(readXls(new URL("./__fixtures__/Talita_Parte_I.xls", import.meta.url))));
  expectXls(rows.size).toBe(428);
  const r = rows.get("225021")!;
  expectXls(r.material).toBe("BETON MATT ARAUCO18");
  expectXls(r.length).toBe(2385);
  expectXls(r.width).toBe(80);
  expectXls(r.labels["peca"]).toBe("194-Lateral");
});

import { edgesFromName, edgesFromObs } from "./f4g-sheet";
describe("fitas de borda da planilha", () => {
  it("lê letras do nome", () => {
    const e = edgesFromName("1192676-Base F0.45E0.45D0.45T0.45");
    expect([...e.keys()].sort()).toEqual(["bottom", "left", "right", "top"]);
    expect(e.get("bottom")).toBe("0,45");
    expect(edgesFromName("1198750-Lateral Dir F0.45T0.45").size).toBe(2);
    expect(edgesFromName("247-Porta Esq 1").size).toBe(0);
  });
  it("lê observação Lam", () => {
    expect([...edgesFromObs("Lam 1C e 1L")!].sort()).toEqual(["bottom", "left"]);
    expect(edgesFromObs("Lam. 4L Porta Esq")!.size).toBe(4);
    expect([...edgesFromObs(" Lam 2C 1L c/ furos")!].sort()).toEqual(["bottom", "left", "top"]);
    expect(edgesFromObs("Enc. p/ Engrossar")).toBeNull();
  });
  it("aplica na peça mesclada", () => {
    const row = parseF4gSheet(sheet).get("219571")!;
    const p = mergeF4gWithSheet(parseF4g(f4g, "219571.f4g").piece, row, []);
    expect(p.edgeBanding).toEqual({ top: true, bottom: true, left: true, right: true });
    expect(p.edgeTapes?.top).toBe("FITA BRANCO15 0,45");
  });
});


describe("correção auditável de fita na lateral esquerda 1198750 (referência 222042)", () => {
  const sourceName = "1198750-Lateral Esq F0.45D0.45T0.45";
  const correctedName = "1198750-Lateral Esq F0.45E0.45T0.45";
  const pieceFor = (program: string) => parseF4g(
    "[header]\\nl=416\\nh=425\\nt=15\\n[/header]".replace(/\\\\n/g, "\\n"),
    program,
  ).piece;
  const rowFor = (program: string, name = sourceName) => ({
    program, material: "BRANCO15", quantity: 1, length: 416, width: 425,
    angle: 2, mirror: 0,
    labels: { peca: name, obs: "Lam 2C 1L c/ furos", dimensao: "416x425x15", chapa: "BRANCO15.5mm" },
  });

  it.each(["222042.f4g", "222079.f4g", "999888.f4g"])(
    "corrige %s e os futuros projetos com a mesma peça, mantendo geometria e IDs",
    (program) => {
      const row = rowFor(program);
      const before = JSON.stringify(row);
      const raw = pieceFor(program);
      const warnings: string[] = [];
      const result = mergeF4gWithSheet(raw, row, warnings);
      expect(result.edgeBanding).toEqual({ top: true, bottom: true, left: true, right: false });
      expect(result.edgeTapes?.left).toBe("FITA BRANCO15 0,45");
      expect(result.edgeTapes?.right).toBeNull();
      expect(result.name).toBe(correctedName);
      expect(result.felderSheetLabels?.peca).toBe(correctedName);
      expect(result.code).toBe(raw.code);
      expect(result.width).toBe(raw.width);
      expect(result.height).toBe(raw.height);
      expect(result.operations).toEqual(raw.operations);
      expect(JSON.stringify(row)).toBe(before); // arquivo original permanece auditável
      expect(warnings.some((message) => message.includes("corrigida de D0.45") && message.includes(program))).toBe(true);
      expect(warnings.some((message) => message.includes("fitas do nome"))).toBe(false);
    },
  );

  it("não aplica a correção duas vezes na planilha já corrigida", () => {
    const warnings: string[] = [];
    const result = mergeF4gWithSheet(pieceFor("222042.f4g"), rowFor("222042.f4g", correctedName), warnings);
    expect(result.edgeBanding).toEqual({ top: true, bottom: true, left: true, right: false });
    expect(result.name).toBe(correctedName);
    expect(warnings.some((message) => message.includes("corrigida de D0.45"))).toBe(false);
  });

  it("não inverte fitas de outras peças, mesmo que tragam o código D0.45", () => {
    const cases = [
      { name: "999999-Lateral Esq F0.45D0.45T0.45" },
      { name: "1198750-Lateral Dir F0.45D0.45T0.45" },
      { name: "1198750-Lateral Esq F0.45E0.45D0.45T0.45" },
    ];
    for (const { name } of cases) {
      const warnings: string[] = [];
      const result = mergeF4gWithSheet(pieceFor("888888.f4g"), rowFor("888888.f4g", name), warnings);
      expect(result.edgeBanding.right).toBe(true);
      expect(result.name).toBe(name);
      expect(warnings.some((message) => message.includes("corrigida de D0.45"))).toBe(false);
    }
  });

  it("não corrige quando a orientação, medidas ou espessura não são as validadas", () => {
    const base = rowFor("123456.f4g");
    const cases = [
      { ...base, angle: 1 },
      { ...base, mirror: 1 },
      { ...base, width: 450 },
      { ...base, length: 400 },
    ];
    for (const row of cases) {
      const warnings: string[] = [];
      const result = mergeF4gWithSheet(pieceFor(row.program), row, warnings);
      expect(result.name).toBe(sourceName);
      expect(warnings.some((message) => message.includes("corrigida de D0.45"))).toBe(false);
    }
    const differentThickness = { ...pieceFor("123456.f4g"), thickness: 18 };
    const warnings: string[] = [];
    expect(mergeF4gWithSheet(differentThickness, base, warnings).name).toBe(sourceName);
  });
});
