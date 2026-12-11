import { describe, expect, it } from "vitest";
import { panelShapeFromXml, parsePromobSceneRoot, promobSceneToPieces } from "./promob-3d";
import type { TechnicalSurface } from "./promob-technical-surfaces";
import { readPromobPreviewFeature, type PromobPreviewFeature } from "./promob-preview-features";

type TestNode = { localName: string; children: TestNode[]; getAttribute(key: string): string | null; textContent: string };
function node(localName: string, attributes: Record<string, string> = {}, children: TestNode[] = [], textContent = ""): TestNode {
  return { localName, children, getAttribute: (key) => attributes[key] ?? null, textContent };
}
const xml = (element: TestNode) => element as unknown as Element;
const attributes = (values: Record<string, string>) => node("ATTRIBUTES", {}, Object.entries(values).map(([ID, VALUE]) => node("ATTRIBUTE", { ID, VALUE })));
const insertion = node("POSICAOINSERCAO", {}, [node("PONTOBASE", { X: "100", Y: "200", Z: "300" })]);
const limits = node("LIMITS", {}, [node("MIN"), node("MAX", { X: "450", Y: "30", Z: "15" })]);
const outline = node("REGIONS", {}, [node("REGION", { ID: "OPE_CNC_FACE_INFERIOR_MOVIMENTACAO" }, [
  node("POSITION", {}, [node("NORMAL", { C: "-1" })]),
  node("POINTS", {}, [node("POINT"), node("POINT", { X: "-40" }),
    node("POINT", { X: "-40", Y: "6" }), node("POINT", { Y: "6" })]),
])]);

describe("prévia visual de operações .promob", () => {
  it("transforma o contorno inferior e usa a normal e a rotação da inserção", () => {
    const rotated = node("POSICAOINSERCAO", {}, [node("PONTOBASE", { X: "100", Y: "200", Z: "300" }), node("ROTATION", {}, [], "90")]);
    const operation = node("INFORMACOES", { ID: "OPE_CNC" }, [rotated, outline, attributes({ CNC: "2000" })]);
    const parent = node("INFORMACOES", { ID: "aca_ope_can_lin" }, [node("HOLE", { DEPTH: "8" })]);
    const result = readPromobPreviewFeature(xml(operation), xml(parent), "m", "id");
    expect(result).toMatchObject({ kind: "machining", label: "Canal", moduleId: "m", code: "2000", depth: 8 });
    expect(result?.position).toEqual([97, 220, 300]);
    expect(result?.lines).toHaveLength(4);
  });

  it("herda o nome da furação e conserva o contorno nativo sem inventar profundidade", () => {
    const operation = node("INFORMACOES", { ID: "OPE_CNC" }, [insertion, outline, attributes({ CNC: "1010" })]);
    const parent = node("INFORMACOES", { ID: "aca_cnc_can_dob" }, [attributes({ DESCRIPTION: "Furação Caneco de Dobradiça e Marcações" })]);
    const result = readPromobPreviewFeature(xml(operation), xml(parent), "m", "id");
    expect(result).toMatchObject({ kind: "hole", label: "Furação Caneco de Dobradiça e Marcações" });
    expect(result?.depth).toBeUndefined();
    expect(readPromobPreviewFeature(xml(node("INFORMACOES", { ID: "OPE_CNC" }, [insertion])), undefined, "", "id")).toBeNull();
  });

  it("identifica dobradiças e omite as duplicatas e os trilhos", () => {
    const hinge = node("INFORMACOES", { ID: "aca_ope_dob_ret" }, [insertion, limits, attributes({ DESCRIPTION: "Dobradiça Reta - @catálogo" })]);
    expect(readPromobPreviewFeature(xml(hinge), undefined, "m", "id")).toMatchObject({
      kind: "hinge", label: "Dobradiça Reta", position: [325, 215, 307.5],
    });
    const nestedHinge = node("INFORMACOES", { ID: "dob_ret" }, [insertion, limits, attributes({ DESCRIPTION: "Dobradiça Reta" })]);
    expect(readPromobPreviewFeature(xml(nestedHinge), xml(hinge), "m", "id")).toBeNull();
    const slide = node("INFORMACOES", { ID: "TRI_EXT_COR_INV" }, [insertion, limits]);
    expect(readPromobPreviewFeature(xml(slide), undefined, "m", "id")).toBeNull();
  });

  it("respeita a hierarquia do módulo e mantém os registros fora das peças de corte", () => {
    const collected: PromobPreviewFeature[] = [];
    const hinge = node("INFORMACOES", { ID: "aca_ope_dob_ret" }, [insertion, limits]);
    const hiddenHinge = node("INFORMACOES", { ID: "aca_ope_dob_ret", VISIBLE: "N" }, [insertion, limits]);
    const panel = node("INFORMACOES", { ID: "painel" }, [insertion, limits,
      node("MODELS", {}, [node("MODEL", { IDMODELTYPE: "mdf_faces_teste" })])]);
    const root = node("AMBIENT3D", {}, [
      node("INFORMACOES", { ID: "armario" }, [node("ASSOCIATIONREGISTRY", { UNIQUEID: "m1" }),
        node("INFORMACOESCOLECAO", {}, [panel, hinge, hiddenHinge])]),
    ]);
    const scene = parsePromobSceneRoot(xml(root), { onPreviewFeature: (feature) => collected.push(feature) });
    expect(collected).toHaveLength(1);
    expect(collected[0]).toMatchObject({ kind: "hinge", moduleId: "m1" });
    expect(scene).not.toHaveProperty("features");
    expect(promobSceneToPieces(scene, "teste.promob")).toHaveLength(1);
    expect(promobSceneToPieces(scene, "teste.promob")[0]?.operations).toEqual([]);
  });
});

describe("geometria de detalhamento técnico do Promob", () => {
  it("aplica a rotação da região e conserva um retângulo menor que o limite da peça", () => {
    const region = node("REGION", { ID: "PAINEL_FACE_SUPERIOR_CONTORNO" }, [
      node("POSITION", {}, [node("PONTOBASE", { X: "45", Y: "10" }), node("ROTATION", {}, [], "90")]),
      node("POINTS", {}, [node("POINT"), node("POINT", { X: "60" }),
        node("POINT", { X: "60", Y: "30" }), node("POINT", { Y: "30" })]),
    ]);
    const result = panelShapeFromXml(xml(node("INFORMACOES", {}, [node("REGIONS", {}, [region])])), [0, 0, 0], [50, 80, 18]);
    expect(result.issue).toBeUndefined();
    expect(result.shape?.outline.map((point) => point.map(Math.round))).toEqual([[45, 10], [45, 70], [15, 70], [15, 10]]);
  });

  it("importa o vidro visível em coordenadas mundiais sem transformá-lo em peça de corte", () => {
    const collected: TechnicalSurface[] = [];
    const makeGlass = (visible: string) => node("INFORMACOES", { ID: "ace_vid_pta", TYPE: "GEOMETRY", VISIBLE: visible }, [
      insertion, node("GEOMETRY"), outline,
      node("MODELS", {}, [node("MODEL", { IDMODELTYPE: "ace_vid_4mm_ref_bro" })]),
    ]);
    const panel = node("INFORMACOES", { ID: "painel" }, [insertion, limits,
      node("MODELS", {}, [node("MODEL", { IDMODELTYPE: "mdf_faces_teste" })])]);
    const root = node("AMBIENT3D", {}, [
      node("INFORMACOES", { ID: "armario" }, [node("ASSOCIATIONREGISTRY", { UNIQUEID: "m1" }),
        node("INFORMACOESCOLECAO", {}, [panel, makeGlass("Y"), makeGlass("N")])]),
    ]);
    const scene = parsePromobSceneRoot(xml(root), { onTechnicalSurface: (surface) => collected.push(surface) });
    expect(collected).toHaveLength(1);
    expect(collected[0]).toMatchObject({
      moduleId: "m1", outline: [[100, 200, 300], [140, 200, 300], [140, 206, 300], [100, 206, 300]],
    });
    expect(promobSceneToPieces(scene, "teste.promob")).toHaveLength(1);
  });
});
