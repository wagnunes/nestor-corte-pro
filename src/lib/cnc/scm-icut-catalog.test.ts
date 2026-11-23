import { describe, expect, it } from "vitest";
import { inspectScmIcutCatalog } from "./scm-icut-catalog";

// Arquivos sintéticos derivados da estrutura observada em 9 exemplares.
// Não contêm dados de clientes, configurações privadas nem código do iCut.
const R = "com.geeksystem.cutplanning.cutplan";
const M = R + ".material", P = M + ".program", C = P + ".cut", D = C + ".data";
const cut = (type: string, value: number, nested = false) =>
  "<" + C + ' id="1" iswaste="false" quantity="1" type="' + type + '" value="' + value + '"' +
  (nested ? "><" + D + ' quantity="1" template="1" /></' + C + ">" : " />");
const program = (parts: string, qty = 1, thick = 15) =>
  "<" + P + ' id="1" width="1840" lenght="2740" thickness="' + thick +
  '" quantity="' + qty + '">' + parts + "</" + P + ">";
const material = (code: string, thick: number, contents: string) =>
  "<" + M + ' code="' + code + '" description="Teste" type="MDF" width="1840" lenght="2740" thickness="' + thick + '">' +
  contents + "</" + M + ">";
const document = (contents: string) =>
  '<?xml version="1.0" encoding="UTF-8" standalone="no"?><' + R +
  ' code="PILOTO" version="2.1.3b82" id="1">' + contents + "</" + R + ">";

describe("Auditoria somente-leitura de catálogo iCut", () => {
  it("lê múltiplos materiais e registra X*, Y*, P*, RP, P e metadados cut.data sem perdê-los", () => {
    const xml = document(
      material("7002", 15,
        program(cut("RP", 5) + cut("P", 1300) + cut("RY", 12) +
          cut("Y", 600, true) + cut("X*", 0) + cut("P*", 0), 2)) +
      material("7001", 6,
        program(cut("RX", 19.2) + cut("X", 300) + cut("Y*", 0) +
          cut("RU", 4.2) + cut("U", 120), 1, 6)),
    );
    const result = inspectScmIcutCatalog(xml);
    expect(result).toMatchObject({
      projectCode: "PILOTO", version: "2.1.3b82",
      materialCount: 2, programCount: 2, programCopies: 3, cutCount: 11,
      cutDataCount: 1, unknownCommands: [],
    });
    expect(result.commands).toMatchObject({ RP: 1, P: 1, "P*": 1, "X*": 1, "Y*": 1, RU: 1 });
    expect(result.materials[0]).toMatchObject({
      thickness: 15, programCount: 1, cutCount: 6, programCopies: 2, cutDataCount: 1,
      refilosX: [12],
    });
    expect(result.materials[1]).toMatchObject({
      thickness: 6, programCount: 1, cutCount: 5, refilosY: [19.2], kerfMarkers: [4.2],
    });
  });

  it("registra dois refilos diferentes sem assumir um único valor para todos os materiais", () => {
    const xml = document(material("001", 15,
      program(cut("RY", 5) + cut("RX", 9.2) + cut("RU", 4.2) + cut("Y", 400)) +
      program(cut("RY", 15) + cut("RX", 19.2) + cut("RV", 4.2) + cut("RS", 4.2))));
    const result = inspectScmIcutCatalog(xml);
    expect(result.materials[0]?.refilosX).toEqual([5, 15]);
    expect(result.materials[0]?.refilosY).toEqual([9.2, 19.2]);
    expect(result.materials[0]?.kerfMarkers).toEqual([4.2]);
    expect(result.programCount).toBe(2);
    expect(result.cutCount).toBe(8);
  });

  it("inventaria 18 tipos documentados sem converter em movimentos CNC", () => {
    const types = ["RY","RX","RP","RU","RV","RS","X","Y","P","U","V","S","X*","Y*","P*","U*","V*","S*"];
    const xml = document(material("001", 15, program(types.map((name) => cut(name, 4.2)).join(""))));
    const parsed = inspectScmIcutCatalog(xml);
    expect(parsed.cutCount).toBe(18);
    expect(Object.keys(parsed.commands).sort()).toEqual([...types].sort());
    expect(parsed.unknownCommands).toEqual([]);
  });

  it("comandos novos permanecem visíveis para análise, mas são classificados como desconhecidos", () => {
    const result = inspectScmIcutCatalog(document(material("001", 15, program(cut("M6", 2)))));
    expect(result.unknownCommands).toEqual(["M6"]);
  });

  it("falha com DTD, estrutura incompleta, medidas inconsistentes e cut.data não reconhecido", () => {
    const ok = document(material("001", 15, program(cut("RY", 12))));
    expect(() => inspectScmIcutCatalog("<!DOCTYPE d SYSTEM='file:///tmp'>"+ok)).toThrow(/DTD/i);
    expect(() => inspectScmIcutCatalog(ok.replace("</" + P + ">", ""))).toThrow(/incompleta/i);
    expect(() => inspectScmIcutCatalog(ok.replace('width="1840" lenght="2740" thickness="15"', 'width="1800" lenght="2740" thickness="15"')))
      .toThrow(/Dimensões diferentes/i);
    const nested = document(material("001", 15, program(cut("Y", 400, true))));
    expect(() => inspectScmIcutCatalog(nested.replace('template="1"', 'template="abc"')))
      .toThrow(/template/i);
  });

  it("não confunde quantidade de programas com a quantidade de peças", () => {
    const xml = document(material("001", 15, program(cut("P", 1200), 10)));
    const parsed = inspectScmIcutCatalog(xml);
    expect(parsed.programCount).toBe(1);
    expect(parsed.programCopies).toBe(10);
    expect(parsed.cutCount).toBe(1);
  });
});