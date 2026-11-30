import { describe, expect, it } from "vitest";
import { parsePromobSceneRoot, promobSceneToPieces } from "./promob-3d";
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

  it("identifica volumes de ferragens e omite duplicatas aninhadas", () => {
    const hinge = node("INFORMACOES", { ID: "aca_ope_dob_ret" }, [insertion, limits, attributes({ DESCRIPTION: "Dobradiça Reta - @catálogo" })]);
    expect(readPromobPreviewFeature(xml(hinge), undefined, "m", "id")).toMatchObject({
      kind: "hinge", label: "Dobradiça Reta", position: [325, 215, 307.5],
    });
    const nestedHinge = node("INFORMACOES", { ID: "dob_ret" }, [insertion, limits, attributes({ DESCRIPTION: "Dobradiça Reta" })]);
    expect(readPromobPreviewFeature(xml(nestedHinge), xml(hinge), "m", "id")).toBeNull();
    const slide = node("INFORMACOES", { ID: "TRI_EXT_COR_INV" }, [insertion, limits]);
    expect(readPromobPreviewFeature(xml(slide), undefined, "m", "id")?.lines).toHaveLength(12);
  });

  it("respeita a hierarquia do módulo e mantém os registros fora das peças de corte", () => {
    const collected: PromobPreviewFeature[] = [];
    const slide = node("INFORMACOES", { ID: "TRI_INT_COR_INV" }, [insertion, limits]);
    const hiddenSlide = node("INFORMACOES", { ID: "TRI_EXT_COR_INV", VISIBLE: "N" }, [insertion, limits]);
    const panel = node("INFORMACOES", { ID: "painel" }, [insertion, limits,
      node("MODELS", {}, [node("MODEL", { IDMODELTYPE: "mdf_faces_teste" })])]);
    const root = node("AMBIENT3D", {}, [
      node("INFORMACOES", { ID: "armario" }, [node("ASSOCIATIONREGISTRY", { UNIQUEID: "m1" }),
        node("INFORMACOESCOLECAO", {}, [panel, slide, hiddenSlide])]),
    ]);
    const scene = parsePromobSceneRoot(xml(root), { onPreviewFeature: (feature) => collected.push(feature) });
    expect(collected).toHaveLength(1);
    expect(collected[0]).toMatchObject({ kind: "slide", moduleId: "m1" });
    expect(scene).not.toHaveProperty("features");
    expect(promobSceneToPieces(scene, "teste.promob")).toHaveLength(1);
    expect(promobSceneToPieces(scene, "teste.promob")[0]?.operations).toEqual([]);
  });
});
