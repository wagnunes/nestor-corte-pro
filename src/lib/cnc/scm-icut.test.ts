import { describe, expect, it } from "vitest";
import { defaultProject } from "./demo";
import { optimizeSeccionadora, type SawSettings } from "./seccionadora";
import { buildScmIcutPilotXml, inspectScmIcutReference, isScmIcutReferenceFilename } from "./scm-icut";
import type { Piece } from "./types";

const R = "com.geeksystem.cutplanning.cutplan";
const M = R + ".material";
const P = M + ".program";
const C = P + ".cut";

/** Fixture sintética com o vocabulário encontrado no arquivo 1702 real.
 * NÃO inclui dados de fabricação específicos do usuário.
 */
const fixture = `<?xml version="1.0" encoding="UTF-8" standalone="no"?><${R} code="1702" description="" id="2" version="2.1.3b82"><${M} code="7002" color="branco_tx_mdf" description="Branco TX 15mm" id="2" lenght="2740.00" stackmax="60" thickness="15.00" type="Branco TX" width="1840.00"><${P} cutted="0" done="false" id="5" iswaste="false" lenght="2740.00" number="1" quantity="1" stacking="60" thickness="15.00" waste="0" width="1840.00"><${C} id="1" iswaste="false" quantity="1" type="RY" value="12.00" /><${C} id="2" iswaste="false" quantity="1" type="Y" value="549.00" /><${C} id="3" iswaste="false" quantity="1" type="RX" value="19.20" /><${C} id="4" iswaste="false" quantity="1" type="X" value="2149.00" /><${C} id="5" iswaste="false" quantity="0" type="U*" value="0.00" /><${C} id="6" iswaste="false" quantity="1" type="RU" value="4.20" /><${C} id="7" iswaste="false" quantity="1" type="U" value="71.50" /></${P}></${M}></${R}>`;
const ref = () => inspectScmIcutReference(fixture);
const simpleFixture = fixture
  .replace(`<${C} id="5" iswaste="false" quantity="0" type="U*" value="0.00" />`, "")
  .replace(`<${C} id="7" iswaste="false" quantity="1" type="U" value="71.50" />`, "");
/** Referência sintética restrita a marcadores reconhecidos pelo piloto. */
const simpleRef = () => inspectScmIcutReference(simpleFixture);
const sawConfig = (): SawSettings => ({
  width: 1840, height: 2740, margin: 0, marginX: 12, marginY: 19.2,
  kerf: 4.2, direction: "X", minOffcutSide: 100,
});
const piece = (id: string, width: number, height: number, qty = 1): Piece => ({
  id, code: id, name: id, material: "Branco TX", thickness: 15, width, height,
  quantity: qty, grainDirection: "none", rotationLocked: false,
  edgeBanding: { top: false, bottom: false, left: false, right: false },
  face: "TOP", operations: [], origin: { file: "teste.csv", line: 1, jsonPath: null },
});
const optimize = (pieces: Piece[], config = sawConfig()) =>
  optimizeSeccionadora(pieces, { ...defaultProject().settings, allowRotation: false }, config);

describe("SCM iCut: leitura e piloto XML CutPlanning", () => {
  it("lê os identificadores e refilos do exemplar sem supor sentido dos comandos avançados", () => {
    const r = ref();
    expect(r).toMatchObject({
      projectCode: "1702", version: "2.1.3b82", materialCode: "7002",
      materialType: "Branco TX", description: "Branco TX 15mm",
      width: 1840, length: 2740, thickness: 15, trimX: 12, trimY: 19.2,
      kerf: 4.2, stackmax: 60, programCount: 1, cutCount: 7,
    });
    expect(r.types).toMatchObject({ RY: 1, RX: 1, Y: 1, X: 1, "U*": 1, RU: 1, U: 1 });
  });
  it("rejeita DTD, entidade externa, cortes desconhecidos e divergências da referência", () => {
    expect(() => inspectScmIcutReference("<!DOCTYPE a SYSTEM='file:///etc/passwd'>" + fixture))
      .toThrow(/entidades/i);
    expect(() => inspectScmIcutReference(fixture.replace('type="RU"', 'type="M6"')))
      .toThrow(/desconhecido/i);
    expect(() => inspectScmIcutReference(fixture.replace('type="RX" value="19.20"', 'type="RX" value="19.20"')))
      .not.toThrow();
    expect(() => inspectScmIcutReference(fixture.replace('thickness="15.00" waste="0"', 'thickness="18.00" waste="0"')))
      .toThrow(/dimensões diferentes/i);
  });
  it("gera somente hierarquia simples Y/RX/X em chapas compatíveis e sem CNC", () => {
    const plan = optimize([piece("P01", 400, 600, 2), piece("P02", 350, 750)]);
    expect(plan.unplaced).toHaveLength(0);
    const xml = buildScmIcutPilotXml(plan, simpleRef(), "TESTE_001");
    expect(xml).toContain("<" + R + ' code="TESTE_001"');
    expect(xml).toContain("<" + M + ' code="7002"');
    expect(xml).toContain('type="RY" value="12.00"');
    expect(xml).toContain('type="RX" value="19.20"');
    expect(xml).toContain('type="Y" value="400.00"');
    expect(xml).toContain('type="X" value="600.00"');
    expect(xml).not.toMatch(/type="(?:U|V|S|RU|RV|RS)(?:\*|)"/);
    expect(xml).not.toMatch(/\b(?:G90|G01|M6|F4G|TAP)\b/);
    expect((xml.match(new RegExp("<" + P.replaceAll(".", "\\.") + "\\s", "g")) ?? []).length)
      .toBe(plan.sheets.length);
  });
  it("bloqueia exportação com refilos, kerf, dimensões ou material incompatíveis", () => {
    const good = [piece("A", 350, 600)];
    const standard = optimize(good);
    expect(() => buildScmIcutPilotXml(standard, simpleRef(), "001")).not.toThrow();
    for (const changed of [
      { kerf: 3.2 }, { marginX: 0 }, { marginY: 0 }, { width: 1200 }, { height: 2500 },
    ]) {
      const bad = optimize(good, { ...sawConfig(), ...changed });
      expect(() => buildScmIcutPilotXml(bad, simpleRef(), "001")).toThrow();
    }
    expect(() => buildScmIcutPilotXml(optimize([{ ...good[0]!, material: "Areia" }]), simpleRef(), "001"))
      .toThrow(/material/i);
    expect(() => buildScmIcutPilotXml(standard, simpleRef(), "código com espaço"))
      .toThrow(/Código/i);
  });
  it("não gera arquivo parcial se uma peça não couber", () => {
    const plan = optimize([piece("OK", 350, 600), piece("GIGANTE", 2000, 500)]);
    expect(plan.unplaced).toHaveLength(1);
    expect(() => buildScmIcutPilotXml(plan, simpleRef(), "TESTE_001")).toThrow(/incompleto/i);
  });
  it("exige aceite explícito para estudo baseado em referência com U/U*", () => {
    const plan = optimize([piece("A", 350, 600)]);
    expect(ref().types).toHaveProperty("U");
    expect(ref().types).toHaveProperty("U*");
    expect(() => buildScmIcutPilotXml(plan, ref(), "ESTUDO_COMPLEXO"))
      .toThrow(/não homologadas/i);
    const study = buildScmIcutPilotXml(plan, ref(), "ESTUDO_COMPLEXO", {
      allowComplexReferenceForStudy: true,
    });
    expect(study).toContain('code="ESTUDO_COMPLEXO"');
    expect(study).toContain('description="ESTUDO_NAO_HOMOLOGADO_SEM_CORTE"');
    expect(study).toContain('type="RY" value="12.00"');
    expect(study).toContain('type="RX" value="19.20"');
    expect(study).toContain('type="Y" value="350.00"');
    expect(study).toContain('type="X" value="600.00"');
    expect(study).not.toMatch(/type="(?:U|V|S|P)\*?"/);
  });

  it("mantém os bloqueios geométricos mesmo após aceite de referência complexa", () => {
    const partial = optimize([piece("A", 350, 600), piece("GRANDE", 2000, 500)]);
    expect(() => buildScmIcutPilotXml(partial, ref(), "ESTUDO", {
      allowComplexReferenceForStudy: true,
    })).toThrow(/incompleto/i);
    const badMaterial = optimize([piece("AREIA", 350, 600)]);
    badMaterial.sheets[0]!.material = "AREIA";
    expect(() => buildScmIcutPilotXml(badMaterial, ref(), "ESTUDO", {
      allowComplexReferenceForStudy: true,
    })).toThrow(/Material/i);
    const valid = optimize([piece("A", 350, 600)]);
    valid.sheets[0]!.direction = "Y";
    expect(() => buildScmIcutPilotXml(valid, ref(), "ESTUDO", {
      allowComplexReferenceForStudy: true,
    })).toThrow(/faixas físicas X/i);
  });

  it("mantém o modo sem refilos X/Y explícitos compatível com o legado", () => {
    const x: SawSettings = {
      width: 1840, height: 2740, margin: 10, kerf: 4.2, direction: "X", minOffcutSide: 100,
    };
    const y = { ...sawConfig(), margin: 10, marginX: 10, marginY: 10 };
    const l = optimize([piece("a", 300, 350), piece("b", 310, 370)], x);
    const r = optimize([piece("a", 300, 350), piece("b", 310, 370)], y);
    expect(l.sheets.flatMap((s) => s.items)).toEqual(r.sheets.flatMap((s) => s.items));
    expect(l.utilization).toBe(r.utilization);
  });
  it("com refilos assimétricos, reserva exatamente 12 mm na borda X e 19.2 mm na Y", () => {
    const plan = optimize([piece("A", 200, 600)]);
    expect(plan.sheets[0]?.items[0]).toMatchObject({ x: 12, y: 19.2 });
  });

  it("aceita extensões reais .cutplanning e .xml sem exigir uma barra invertida", () => {
    expect(isScmIcutReferenceFilename("1702.cutplanning")).toBe(true);
    expect(isScmIcutReferenceFilename("referencia.XML")).toBe(true);
    expect(isScmIcutReferenceFilename("1702xcutplanning")).toBe(false);
    expect(isScmIcutReferenceFilename("1702.cutplanning.exe")).toBe(false);
  });

  it("conta 11 programas e 558 cortes em referência SINTÉTICA com as medidas informadas", () => {
    // Reproduz contagens fornecidas, não substitui a auditoria do XML original.
    const programs = Array.from({ length: 11 }, (_, index) => {
      const count = index < 8 ? 51 : 50;
      const types = ["RY", "RX", "RU", "RV", "RS", "Y", "X", "U", "V", "S", "U*", "V*", "S*"];
      const cuts = Array.from({ length: count }, (_, i) => {
        const type = types[i % types.length];
        const value = type === "RY" ? 12 : type === "RX" ? 19.2 :
          type === "RU" || type === "RV" || type === "RS" ? 4.2 : 100;
        return `<${C} id="${i + 1}" type="${type}" value="${value}" />`;
      }).join("");
      return `<${P} id="${index + 1}" width="1840" lenght="2740" thickness="15">${cuts}</${P}>`;
    }).join("");
    const xml = fixture.replace(new RegExp(`<${P.replaceAll(".", "\\.")}\\s[^>]*>[\\s\\S]*?</${P.replaceAll(".", "\\.")}>`), programs);
    const reference = inspectScmIcutReference(xml);
    expect(reference).toMatchObject({ width: 1840, length: 2740, programCount: 11,
      cutCount: 558, trimX: 12, trimY: 19.2, kerf: 4.2 });
    expect(reference.types["RU"]).toBeGreaterThan(0);
    expect(reference.types["RV"]).toBeGreaterThan(0);
    expect(reference.types["RS"]).toBeGreaterThan(0);
    expect(() => inspectScmIcutReference(xml.replace('type="RV" value="4.2"', 'type="RV" value="4.3"')))
      .toThrow(/divergente/i);
  });

  it("exige os pontos literais do root e rejeita estrutura incompleta", () => {
    expect(() => inspectScmIcutReference(fixture.replaceAll(R, R.replaceAll(".", "x"))))
      .toThrow(/Estrutura/i);
    expect(() => inspectScmIcutReference(fixture.replace(`</${P}>`, "")))
      .toThrow(/incompleta/i);
  });

  it("preserva plano e referência e emite apenas RY seguido de Y/RX/X", () => {
    const plan = optimize([piece("A", 400, 600, 2)]);
    const reference = simpleRef();
    const before = structuredClone({ plan, reference });
    const xml = buildScmIcutPilotXml(plan, reference, "ESTUDO");
    const types = [...xml.matchAll(/type="([^"]*)" value=/g)].map((match) => match[1]);
    expect(types).toEqual(["RY", "Y", "RX", "X", "X"]);
    expect({ plan, reference }).toEqual(before);
  });

  it("bloqueia faixas Y e sequência interna não simples", () => {
    const plan = optimize([piece("A", 400, 600)]);
    const sheet = plan.sheets[0];
    const item = sheet?.strips[0]?.items[0];
    if (!sheet || !item) throw new Error("Fixture sem faixa/peça");
    sheet.direction = "Y";
    expect(() => buildScmIcutPilotXml(plan, simpleRef(), "ESTUDO")).toThrow(/somente faixas físicas X/i);
    sheet.direction = "X";
    item.y += 1;
    expect(() => buildScmIcutPilotXml(plan, simpleRef(), "ESTUDO")).toThrow(/cortes simples/i);
  });
});
