import { describe, expect, it } from "vitest";
import { isFloorOrCeiling, parsePromobSceneRoot } from "./promob-3d";

describe("isFloorOrCeiling", () => {
  it("identifica piso, teto e pisoteto", () => {
    expect(isFloorOrCeiling("PISO")).toBe(true);
    expect(isFloorOrCeiling("TETO")).toBe(true);
    expect(isFloorOrCeiling("PISOTETO")).toBe(true);
    expect(isFloorOrCeiling("pisoteto_1")).toBe(true);
  });
  it("não classifica paredes nem painéis como piso/teto", () => {
    expect(isFloorOrCeiling("PAREDE")).toBe(false);
    expect(isFloorOrCeiling("PAREDE_2")).toBe(false);
    expect(isFloorOrCeiling("AMBIENTE")).toBe(false);
    expect(isFloorOrCeiling("MODULO_1")).toBe(false);
    expect(isFloorOrCeiling("")).toBe(false);
  });
});

import { triangulatePolygon } from "./promob-3d";

describe("triangulatePolygon", () => {
  // Contorno real da PAREDE de CLOSET_JOIVILE_CAPELINI.promob (região superior, mundo em mm).
  const base: [number, number] = [24.48, 1185.379];
  const rel: [number, number][] = [[0, 0], [-600, 0], [-600, 2970], [2910, 2970], [2910, 480], [750, 480], [750, -2412.857], [900, -2412.857],
    [900, 330], [3060, 330], [3060, 3120], [-750, 3120], [-750, -150], [0, -150]];
  const outline = rel.map(([x, y]) => [base[0] + x, base[1] + y] as [number, number]);
  const area = (p: [number, number][]) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]!; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
  it("cobre exatamente a área do contorno côncavo da parede", () => {
    const tris = triangulatePolygon(outline);
    expect(tris).toHaveLength(outline.length - 2);
    const sum = tris.reduce((s, t) => s + area(t.map((k) => outline[k]!)), 0);
    expect(sum).toBeCloseTo(area(outline), 3);
    const xs = outline.map((p) => p[0]), ys = outline.map((p) => p[1]);
    expect(Math.min(...xs)).toBeCloseTo(-725.52, 3); expect(Math.max(...xs)).toBeCloseTo(3084.48, 3);
    expect(Math.min(...ys)).toBeCloseTo(-1227.478, 3); expect(Math.max(...ys)).toBeCloseTo(4305.379, 3);
  });
});

function xmlElement(tag: string, values: Record<string, string | number> = {}, children: Element[] = []) {
  return {
    localName: tag, children, getAttribute: (key: string) => key in values ? String(values[key]) : null,
  } as unknown as Element;
}

it("reconstrói o perfil inclinado na posição da cena e mantém o importador de produção independente", () => {
  const face = (id: string, points: number[][], normal: number[] = [0, 0, 1], origin: number[] = [0, 0, 0]) =>
    xmlElement("REGION", { ID: "PAINEL_" + id + "_MOVIMENTACAO" }, [
      xmlElement("POSITION", {}, [
        xmlElement("NORMAL", { A: normal[0]!, B: normal[1]!, C: normal[2]! }),
        xmlElement("PONTOBASE", { X: origin[0]!, Y: origin[1]!, Z: origin[2]! }),
      ]),
      xmlElement("POINTS", {}, points.map(([x, y]) => xmlElement("POINT", { X: x!, Y: y! }))),
    ]);
  const regions = [
    face("FACE_INFERIOR", [[0, 0], [-10, 0], [-10, 6], [0, 6]], [0, 0, -1]),
    face("FACE_PERFIL", [[0, 0], [0, 10], [-1, 9], [-1, 1]], [0, -1, 0]),
    face("FACE_PERFIL", [[0, 0], [0, 10], [-1, 9], [-1, 1]], [0, 1, 0], [10, 6, 0]),
    face("FACE_PERFIL", [[0, 0], [0, -6], [-Math.SQRT2, -6], [-Math.SQRT2, 0]], [-1, 0, 1]),
    face("FACE_PERFIL", [[0, 0], [0, 6], [-Math.SQRT2, 6], [-Math.SQRT2, 0]], [1, 0, 1], [10, 0, 0]),
    face("FACE_SUPERIOR", [[1, 0], [9, 0], [9, 6], [1, 6]], [0, 0, 1], [0, 0, 1]),
  ];
  const createScene = (items: Element[]) => xmlElement("AMBIENT3D", {}, [
    xmlElement("INFORMACOES", { ID: "Painel" }, [
      xmlElement("POSICAOINSERCAO", {}, [xmlElement("PONTOBASE", { X: 100, Y: 300, Z: 400 })]),
      xmlElement("LIMITS", {}, [xmlElement("MIN"), xmlElement("MAX", { X: 11, Y: 6, Z: 1 })]),
      xmlElement("REGIONS", {}, items),
      xmlElement("MODELS", {}, [xmlElement("MODEL", { IDMODELTYPE: "faces_teste" })]),
    ]),
  ]);
  const scene = createScene(regions);
  const part = parsePromobSceneRoot(scene, { readTechnicalFaces: true }).parts[0]!;
  expect(part.technicalFaces).toHaveLength(6);
  expect(part.size).toEqual([10, 6, 1]);
  expect(part.technicalFaces![5]!.outer[0]).toEqual([101, 300, 401]);
  expect(parsePromobSceneRoot(scene).parts[0]).toMatchObject({ size: [11, 6, 1] });
  expect(parsePromobSceneRoot(createScene(regions.slice(1)), { readTechnicalFaces: true }).parts[0]!.technicalFaces).toBeUndefined();
});
