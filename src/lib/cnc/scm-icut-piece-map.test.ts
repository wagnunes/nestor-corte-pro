import { describe, expect, it } from "vitest";
import { defaultProject } from "./demo";
import { optimizeSeccionadora, type SawSettings } from "./seccionadora";
import { buildScmIcutPilotXml, inspectScmIcutReference } from "./scm-icut";
import { scmIcutPilotPieceMapCsv } from "./scm-icut-piece-map";
import type { Piece } from "./types";

const ROOT = "com.geeksystem.cutplanning.cutplan";
const MAT = ROOT + ".material";
const PROGRAM = MAT + ".program";
const CUT = PROGRAM + ".cut";
const refXml = '<?xml version="1.0" encoding="UTF-8" standalone="no"?>' +
  "<" + ROOT + ' code="TESTE" description="" id="2" version="2.1.3b82">' +
  "<" + MAT + ' code="7002" color="branco" description="Branco TX 15mm" id="2" ' +
  'lenght="2740.00" stackmax="60" thickness="15.00" type="Branco TX" width="1840.00">' +
  "<" + PROGRAM + ' id="5" number="1" quantity="1" stacking="60" lenght="2740.00" ' +
  'thickness="15.00" width="1840.00">' +
  ["RY:5", "Y:400", "RX:9.2", "X:600", "RU:4.2"].map((v, idx) => {
    const [type, value] = v.split(":");
    return "<" + CUT + ' id="' + (idx + 1) + '" quantity="1" type="' +
      type + '" value="' + value + '" />';
  }).join("") +
  "</" + PROGRAM + "></" + MAT + "></" + ROOT + ">";
const reference = () => inspectScmIcutReference(refXml);
const settings: SawSettings = {
  width: 1840, height: 2740, margin: 0, marginX: 5, marginY: 9.2,
  kerf: 4.2, direction: "X", minOffcutSide: 100,
};
const piece = (code: string, width: number, height: number, quantity = 1): Piece => ({
  id: "ID_" + code, code, name: code, material: "Branco TX", thickness: 15,
  width, height, quantity, grainDirection: "none", rotationLocked: false,
  edgeBanding: { top: false, bottom: false, left: false, right: false },
  face: "TOP", operations: [],
  origin: { file: "origem.csv", line: 1, jsonPath: null },
});
const plan = (parts: Piece[]) => optimizeSeccionadora(
  parts, { ...defaultProject().settings, allowRotation: false }, settings,
);

describe("SCM iCut — mapa complementar de rastreabilidade do piloto", () => {
  it("relaciona cada X do XML ao código e ID da peça, inclusive cópias", () => {
    const current = plan([piece("P1", 400, 600, 2), piece("P2", 220, 450)]);
    const xml = buildScmIcutPilotXml(current, reference(), "ESTUDO_001");
    const text = scmIcutPilotPieceMapCsv(current, reference(), "ESTUDO_001");
    const lines = text.replace(/^\uFEFF/, "").trim().split("\r\n");
    expect(lines).toHaveLength(current.totalPieces + 1);
    expect(lines[0]).toContain('"Comando_X_XML"');
    expect(lines.filter((line) => line.includes('"P1"'))).toHaveLength(2);
    expect(lines.filter((line) => line.includes('"P2"'))).toHaveLength(1);
    expect(lines).toContainEqual(expect.stringContaining('"ID_P1"'));
    expect(lines[1]).toContain('"ESTUDO_NAO_HOMOLOGADO_SEM_COMANDO_DE_MAQUINA"');
    const ids = [...xml.matchAll(/<com\.geeksystem\.cutplanning\.cutplan\.material\.program\.cut id="(\d+)"[^>]*type="X"/g)]
      .map((m) => Number(m[1]));
    const mappedIds = lines.slice(1).map((line) => Number(line.split(";")[4]?.replaceAll('"', "")));
    expect(mappedIds.sort((a, b) => a - b)).toEqual(ids.sort((a, b) => a - b));
  });

  it("usa o empilhamento inteiro igual ao arquivo nativo, sem atributo 60.00", () => {
    const xml = buildScmIcutPilotXml(plan([piece("P1", 400, 600)]), reference(), "ESTUDO_002");
    expect(xml).toContain('stackmax="60"');
    expect(xml).toContain('stacking="60"');
    expect(xml).not.toContain('stackmax="60.00"');
    expect(xml).not.toContain('stacking="60.00"');
    expect(() => inspectScmIcutReference(refXml.replace('stackmax="60"', 'stackmax="60.5"')))
      .toThrow(/incompatíveis/i);
  });

  it("não inventa códigos de peças dentro do XML", () => {
    const current = plan([piece("CODIGO_UNICO_P1", 400, 600)]);
    const xml = buildScmIcutPilotXml(current, reference(), "ESTUDO_003");
    const csv = scmIcutPilotPieceMapCsv(current, reference(), "ESTUDO_003");
    expect(xml).not.toContain("CODIGO_UNICO_P1");
    expect(csv).toContain("CODIGO_UNICO_P1");
  });

  it("bloqueia o mapa quando o plano não pode gerar um XML piloto", () => {
    const current = plan([piece("OK", 300, 600)]);
    current.sheets[0]!.thickness = 18;
    expect(() => scmIcutPilotPieceMapCsv(current, reference(), "ESTUDO_004"))
      .toThrow(/Espessura física diferente/i);
  });

  it("neutraliza textos de células que seriam interpretados como fórmulas", () => {
    const csv = scmIcutPilotPieceMapCsv(plan([piece("=SUM(1)", 400, 600)]),
      reference(), "ESTUDO_005");
    expect(csv).toContain("\"'=SUM(1)\"");
  });
});
