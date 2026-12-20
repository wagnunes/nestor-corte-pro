import { afterEach, describe, expect, it, vi } from "vitest";
import { readExecutiveEntities, entityBounds } from "./entities";
import { WorkerXmlParser } from "./xml";
const module = (id: string, type: string, x: number, y: number, z: number, w: number, d: number, h: number, children = "", extra = "") =>
  `<INFORMACOES ID="${id}" TYPE="${type}"><ASSOCIATIONREGISTRY UNIQUEID="${id}-unique"/><POSICAOINSERCAO><PONTOBASE X="${x}" Y="${y}" Z="${z}"/>${extra}</POSICAOINSERCAO><INSERTDIMENSION WIDTH="${w}" HEIGHT="${h}" DEPTH="${d}"/><INFORMACOESCOLECAO>${children}</INFORMACOESCOLECAO></INFORMACOES>`;
afterEach(() => vi.unstubAllGlobals());
describe("envelopes nominais documentais do Promob", () => {
  it("preserva 710 e 700 declarados, associa grupo e parede e não reinterpreta peças", () => {
    vi.stubGlobal("DOMParser", WorkerXmlParser);
    const a = module("pla_a", "WARDROBE", -182.725, 5030.337, 1610, 710, 425, 1000);
    const b = module("pla_b", "WARDROBE", 527.275, 4885.337, 1610, 700, 280, 1000);
    const xml = `<AMBIENT3D>${module("PAREDE", "WALL", 0, 0, 0, 1747, 1482, 2710,
      module("GROUPENTITY", "GROUPENTITY", -200.725, 5030.337, 1592, 1428, 445, 1018, a + b))}</AMBIENT3D>`;
    const entities = readExecutiveEntities(xml), cabinets = entities.filter((e) => e.kind === "module");
    expect(cabinets).toHaveLength(2);
    for (const [i, e] of cabinets.entries()) { const b = entityBounds(e, [0, -1]); expect(b.right - b.left).toBeCloseTo([710, 700][i]!, 8); }
    expect(cabinets.every((e) => e.groupId === "GROUPENTITY-unique" && e.wallId === "PAREDE-unique")).toBe(true);
    expect(entityBounds(entities.find((e) => e.kind === "group")!, [0, -1]).bottom).toBe(1592);
  });
  it("preserva rotação de contexto e seus LIMITS locais sem cotá-lo como módulo", () => {
    vi.stubGlobal("DOMParser", WorkerXmlParser);
    const context = module("bacia", "OBJECT", 100, 200, 0, 50, 80, 100, "", '<ROTATION>90</ROTATION>')
      .replace('<INSERTDIMENSION', '<LIMITS><MIN X="0" Y="-80" Z="0"/><MAX X="50" Y="0" Z="100"/></LIMITS><INSERTDIMENSION');
    const xml = `<AMBIENT3D>${module("PAREDE", "WALL", 0, 0, 0, 1747, 1482, 2710, context)}</AMBIENT3D>`;
    const entity = readExecutiveEntities(xml)[0]!;
    expect(entity.kind).toBe("context");
    const b = entityBounds(entity, [0, -1]);
    expect(b.left).toBeCloseTo(100); expect(b.right).toBeCloseTo(180);
    expect(b.back).toBeCloseTo(-250); expect(b.front).toBeCloseTo(-200);
  });
  it("não inventa posição para entidade incompleta ou tamponamento de normal desconhecida", () => {
    vi.stubGlobal("DOMParser", WorkerXmlParser);
    const xml = `<AMBIENT3D>${module("tmp_sim", "OBJECT", 0, 0, 0, 1000, 400, 18)}${module("pla_incompleto", "WARDROBE", 0, 0, 0, 600, 400, 700).replace(' X="0"', '')}</AMBIENT3D>`;
    expect(readExecutiveEntities(xml)).toEqual([]);
  });
});
