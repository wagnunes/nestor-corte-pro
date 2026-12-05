import { describe, expect, it } from "vitest";
import { applyDxfContours, editDxfContourOperation, parseDxfContoursForPiece, positionDxfContour, transformDxfGroup } from "./dxf-piece-contours";
import { decodePoints } from "./geometry";
import { duplicateOperation } from "./operation-duplicate";
import { graphicOperationAnchor, hitGraphicOperation, transformGraphicOperations } from "./piece-graphic-editor";
import { generatePieceDxf } from "./dxf";
import { readDxfShapes } from "./dxf-import";
import { mapSheetOperations } from "./cnc/operation-mapper";
import { TEST_CNC_SETTINGS } from "./cnc/test-tools";
import { defaultProject } from "./demo";
import type { NestedSheet, Piece } from "./types";

const piece = (): Piece => ({
  id: "p1", code: "P1", name: "Lateral", material: "MDF", thickness: 18, width: 600, height: 400,
  quantity: 1, operations: [], contour: null,
} as unknown as Piece);

const lw = (layer: string, pts: [number, number, number?][], closed = true) =>
  ["0", "LWPOLYLINE", "8", layer, "90", String(pts.length), "70", closed ? "1" : "0",
    ...pts.flatMap(([x, y, b]) => ["10", String(x), "20", String(y), ...(b ? ["42", String(b)] : [])])].join("\n");
const circle = (layer: string, x: number, y: number, r: number) =>
  ["0", "CIRCLE", "8", layer, "10", String(x), "20", String(y), "40", String(r)].join("\n");
const dxf = (...e: string[]) => ["0", "SECTION", "2", "ENTITIES", ...e, "0", "ENDSEC", "0", "EOF"].join("\n");

describe("importar DXF de contornos para peça existente", () => {
  it("retângulo interno em camada de recorte vira INNER_CUT passante", () => {
    const r = parseDxfContoursForPiece(dxf(lw("RECORTE_PASSANTE", [[100, 100], [200, 100], [200, 150], [100, 150]])), piece());
    expect(r.candidates).toHaveLength(1);
    const c = r.candidates[0]!;
    expect(c.suggestedRole).toBe("INNER_CUT");
    expect(c.depth).toBe(18);
    expect(c.blocked).toBe(false);
    const patch = applyDxfContours(piece(), [{ candidate: c, role: "INNER_CUT", depth: c.depth }], "a.dxf", "t");
    const op = patch.operations[0]!;
    expect(op.type).toBe("INNER_CUT");
    expect([op.x, op.y, op.width, op.height]).toEqual([100, 100, 100, 50]);
    expect(decodePoints(op.metadata["points"])).toHaveLength(4);
  });

  it("círculo Ø80 vira recorte e Ø35 vira furação", () => {
    const r = parseDxfContoursForPiece(dxf(circle("05_RECORTES", 300, 200, 40), circle("0", 50, 50, 17.5)), piece());
    expect(r.candidates).toHaveLength(2);
    expect(r.candidates[0]!.circleDiameter).toBe(80);
    const hole = r.candidates[1]!;
    expect(hole.suggestedRole).toBe("HOLE");
    expect(applyDxfContours(piece(), [{candidate:hole,role:"HOLE",depth:10}], "a.dxf").operations[0])
      .toMatchObject({type:"HOLE",x:50,y:50,diameter:35,depth:10});
  });

  it("forma com bulge gera arco discretizado", () => {
    const r = parseDxfContoursForPiece(dxf(lw("05_RECORTES", [[100, 100, 1], [200, 100], [200, 50]])), piece());
    expect(r.candidates[0]!.points.length).toBeGreaterThan(10);
  });

  it("forma fora da peça fica bloqueada e não é aplicada", () => {
    const r = parseDxfContoursForPiece(dxf(lw("05_RECORTES", [[550, 100], [650, 100], [650, 150], [550, 150]])), piece());
    const c = r.candidates[0]!;
    expect(c.blocked).toBe(true);
    expect(applyDxfContours(piece(), [{ candidate: c, role: "INNER_CUT", depth: 18 }], "a.dxf").operations).toHaveLength(0);
  });

  it("reposiciona um recorte fora da peça e grava suas coordenadas finais", () => {
    const p = piece();
    const source = parseDxfContoursForPiece(
      dxf(lw("RECORTE_PASSANTE", [[850, 70], [950, 70], [950, 120], [850, 120]])), p,
    ).candidates[0]!;
    const moved = positionDxfContour(source, p, { x: -750.25, y: 20.5 });
    expect(source.blocked).toBe(true);
    expect(source.points[0]).toEqual({ x: 850, y: 70 });
    expect(moved).toMatchObject({ blocked: false, issues: [], area: source.area, depth: source.depth });
    const op = applyDxfContours(p, [{ candidate: moved, role: "INNER_CUT", depth: moved.depth }], "a.dxf").operations[0]!;
    expect([op.x, op.y, op.width, op.height]).toEqual([99.75, 90.5, 100, 50]);
    expect(decodePoints(op.metadata["points"])).toEqual(moved.points);
    const outside = positionDxfContour(source, p, { x: -300, y: 0 });
    expect(outside.blocked).toBe(true);
    expect(() => applyDxfContours(p, [{ candidate: { ...outside, blocked: false }, role: "INNER_CUT", depth: 18 }], "a.dxf"))
      .toThrow(/Fora dos limites/);
  });

  it("bloqueia recorte movido que atravessa um recuo no contorno real da peça", () => {
    const p = { ...piece(), contour: [
      { x: 0, y: 0 }, { x: 600, y: 0 }, { x: 600, y: 400 }, { x: 350, y: 400 },
      { x: 350, y: 200 }, { x: 250, y: 200 }, { x: 250, y: 400 }, { x: 0, y: 400 },
    ] };
    const source = parseDxfContoursForPiece(
      dxf(lw("05_RECORTES", [[100, 50], [450, 50], [450, 100], [100, 100]])), p,
    ).candidates[0]!;
    expect(applyDxfContours(p, [{ candidate: source, role: "INNER_CUT", depth: 18 }], "a.dxf").operations).toHaveLength(1);
    const moved = positionDxfContour(source, p, { x: 0, y: 200 });
    expect(() => applyDxfContours(p, [{ candidate: moved, role: "INNER_CUT", depth: 18 }], "a.dxf"))
      .toThrow(/contorno externo/);
  });

  it("seleciona pelo polígono salvo e leva a nova posição e dimensões ao DXF", () => {
    const base = piece();
    const c = parseDxfContoursForPiece(
      dxf(lw("05_RECORTES", [[100, 100], [200, 100], [150, 150]])), base,
    ).candidates[0]!;
    const [cut] = applyDxfContours(base, [{ candidate: c, role: "INNER_CUT", depth: 18 }], "a.dxf").operations;
    const old = { ...cut!, x: 300, y: 300 };
    const withCut = { ...base, operations: [old] };
    expect(graphicOperationAnchor(old)).toEqual({ x: 100, y: 100 });
    expect(hitGraphicOperation(old, { x: 150, y: 125 }, 1)).toBe(true);
    expect(hitGraphicOperation(old, { x: 199, y: 149 }, 1)).toBe(false);
    const moved = transformGraphicOperations(withCut, [old.id], 50, 30);
    expect(moved.error).toBeNull();
    const op = editDxfContourOperation(withCut, moved.operations[0]!, { width: 80, height: 100, depth: 10 });
    expect([op.x, op.y, op.width, op.height, op.depth]).toEqual([150, 130, 80, 100, 10]);
    const points = [{ x: 150, y: 130 }, { x: 230, y: 130 }, { x: 190, y: 230 }];
    expect(decodePoints(op.metadata["points"])).toEqual(points);
    const exported = readDxfShapes(generatePieceDxf({ ...base, operations: [op] }), 0.5);
    expect(exported.shapes.some((shape) => shape.layer === "05_RECORTES" &&
      points.every((p) => shape.pts.some((q) => p.x === q.x && p.y === q.y)))).toBe(true);
    expect(transformGraphicOperations(withCut, [old.id], 550, 0).error).toMatch(/Fora dos limites/);
    const copied = duplicateOperation(op, 20, 30, 1, withCut, () => "copy");
    expect(decodePoints(copied.ops[0]?.metadata["points"])).toEqual(points.map(({ x, y }) => ({ x: x + 20, y: y + 30 })));
    expect(duplicateOperation(op, 0, 0, 1, withCut).error).toMatch(/deslocamento/);
  });

  it("forma aberta é ignorada com aviso", () => {
    const r = parseDxfContoursForPiece(dxf(lw("05_RECORTES", [[100, 100], [200, 100], [200, 150]], false)), piece());
    expect(r.candidates).toHaveLength(0);
    expect(r.warnings.some((w) => w.includes("aberto"))).toBe(true);
  });

  it("contorno externo em L do tamanho da peça vira contorno da peça", () => {
    const L = lw("0", [[0, 0], [600, 0], [600, 200], [300, 200], [300, 400], [0, 400]]);
    const r = parseDxfContoursForPiece(dxf(L), piece());
    const c = r.candidates[0]!;
    expect(c.suggestedRole).toBe("OUTER_CUT");
    const patch = applyDxfContours(piece(), [{ candidate: c, role: "OUTER_CUT", depth: null }], "a.dxf");
    expect(patch.contour).toHaveLength(6);
    expect(patch.operations).toHaveLength(0);
  });

  it("não altera a peça original", () => {
    const p = piece();
    const snapshot = JSON.stringify(p);
    const r = parseDxfContoursForPiece(dxf(lw("05_RECORTES", [[100, 100], [200, 100], [200, 150], [100, 150]])), p);
    applyDxfContours(p, [{ candidate: r.candidates[0]!, role: "INNER_CUT", depth: 18 }], "a.dxf");
    expect(JSON.stringify(p)).toBe(snapshot);
  });

  it("camada sem indicação de passante deixa profundidade null", () => {
    const r = parseDxfContoursForPiece(dxf(lw("FURACAO", [[100, 100], [200, 100], [200, 150], [100, 150]])), piece());
    expect(r.candidates[0]!.depth).toBeNull();
    const patch = applyDxfContours(piece(), [{ candidate: r.candidates[0]!, role: "INNER_CUT", depth: null }], "a.dxf");
    expect(patch.operations[0]!.depth).toBeNull();
  });

  it("converte INSUNITS de polegadas e permite substituir a unidade declarada", () => {
    const input = ["0","SECTION","2","HEADER","9","$INSUNITS","70","1","0","ENDSEC",
      dxf(lw("0",[[1,1],[3,1],[3,2],[1,2]]))].join("\n");
    const result = parseDxfContoursForPiece(input,piece());
    expect(result).toMatchObject({unit:"in",detectedUnit:"in"});
    expect(result.candidates[0]!.points[0]).toEqual({x:25.4,y:25.4});
    const overridden = parseDxfContoursForPiece(input,piece(),{unit:"mm"});
    expect(overridden.candidates[0]!.points[0]).toEqual({x:1,y:1});
  });

  it("pede revisão de camadas ambíguas e limita a profundidade na importação e reedição", () => {
    const p = piece();
    for (const layer of ["RECORTE_6MM","NAO_PASSANTE","05_RECORTES"]) {
      const [candidate] = parseDxfContoursForPiece(dxf(lw(layer,[[10,10],[60,10],[60,40],[10,40]])), p).candidates;
      expect(candidate).toMatchObject({depth:null,depthSource:"ambiguous"});
      const select = (depth:number|null) => applyDxfContours(p,[{candidate:candidate!,role:"INNER_CUT",depth}],"a.dxf");
      expect(() => select(null)).toThrow(/camada.*ambíguo/);
      expect(() => select(19)).toThrow(/espessura/);
      const op = select(6).operations[0]!;
      expect(op.depth).toBe(6);
      expect(() => editDxfContourOperation(p,op,{depth:19})).toThrow(/espessura/);
    }
  });

  it("preserva Z nominal de um recorte raso no TAP e compensa somente o passante", () => {
    const p = piece();
    const [candidate] = parseDxfContoursForPiece(dxf(lw("RECORTE_6MM",[[100,100],[160,100],[160,140],[100,140]])),p).candidates;
    const patch = applyDxfContours(p,[{candidate:candidate!,role:"INNER_CUT",depth:6}],"a.dxf");
    const withCut = {...p,...patch};
    const sheet: NestedSheet = {
      index:1,material:p.material,thickness:18,width:1000,height:1000,usedArea:240000,usableArea:1000000,utilization:.24,
      items:[{instanceId:"p1",pieceId:p.id,code:p.code,x:100,y:100,width:600,height:400,rotation:0,copyIndex:0}],
    };
    const settings = defaultProject().settings;
    const cnn = {...TEST_CNC_SETTINGS,throughOvercut:0.5};
    const shallow = mapSheetOperations(sheet,[withCut],settings,cnn).ops.find((op)=>op.kind==="INNER_CUT");
    expect(shallow?.zCut).toBe(12);
    withCut.operations = [editDxfContourOperation(withCut,patch.operations[0]!,{depth:18})];
    const through = mapSheetOperations(sheet,[withCut],settings,cnn).ops.find((op)=>op.kind==="INNER_CUT");
    expect(through?.zCut).toBe(-0.5);
  });

  it("bloqueia cruzamentos, detecta duplicatas e preserva o ID na substituição", () => {
    const p = piece();
    const pts: [number,number][] = [[10,10],[60,10],[60,40],[10,40]];
    const parsed = parseDxfContoursForPiece(dxf(lw("0",pts),lw("0",[...pts].reverse()),
      lw("0",[pts[0]!,pts[2]!,pts[1]!,pts[3]!])),p);
    const [a,b,c] = parsed.candidates;
    expect(c?.blocked).toBe(true);
    const sel = {candidate:a!,role:"INNER_CUT" as const,depth:8};
    expect(() => applyDxfContours(p,[sel,{...sel,candidate:b!}],"a.dxf")).toThrow(/duplicados/);
    const original = applyDxfContours(p,[sel],"a.dxf","original");
    const withCut = {...p,...original};
    expect(() => applyDxfContours(withCut,[sel],"b.dxf")).toThrow(/já existe/);
    expect(applyDxfContours(withCut,[{...sel,replace:true,depth:6}],"b.dxf").operations)
      .toMatchObject([{id:"original_0",depth:6}]);
  });

  it("lê elipse, spline fechada e bloco com escala, rotação e camada herdada", () => {
    const block = ["0","SECTION","2","BLOCKS","0","BLOCK","2","perfil","10","5","20","0",
      lw("0",[[5,0],[15,0],[15,5],[5,5]]),"0","ENDBLK","0","ENDSEC"].join("\n");
    const insert = ["0","INSERT","2","perfil","8","PASSANTE","10","140","20","90","41","2","42","1","50","90"].join("\n");
    const ellipse = ["0","ELLIPSE","8","0","10","60","20","60","11","20","21","0","40","0.5","41","0","42",String(2*Math.PI)].join("\n");
    const spline = ["0","SPLINE","8","0","70","1","71","1",
      ...[0,0,1,2,3,4,4].flatMap((k) => ["40",String(k)]),
      ...[[200,60],[220,60],[220,80],[200,80],[200,60]].flatMap(([x,y])=>["10",String(x),"20",String(y)])].join("\n");
    const result = parseDxfContoursForPiece(block+"\n"+dxf(ellipse,spline,insert),piece());
    expect(result.candidates).toHaveLength(3);
    expect(result.candidates[0]!.points.length).toBeGreaterThan(12);
    expect(result.candidates[2]).toMatchObject({layer:"PASSANTE",blocked:false,depth:18,area:100});
    expect(result.candidates[2]!.points[0]).toEqual({x:140,y:90});
  });

  it("gira o conjunto mantendo distâncias e protege operações existentes ao trocar o perfil", () => {
    const p = piece();
    const [a,b] = parseDxfContoursForPiece(dxf(
      lw("05_RECORTES",[[20,20],[40,20],[40,40],[20,40]]),
      lw("05_RECORTES",[[80,20],[100,20],[100,40],[80,40]])),p).candidates;
    const [m,n] = transformDxfGroup([a!,b!],{x:15,y:25},90);
    expect(n!.points[0]!.x).toBeCloseTo(m!.points[0]!.x);
    expect(n!.points[0]!.y-m!.points[0]!.y).toBeCloseTo(60);
    const previous = applyDxfContours(p,[{candidate:b!,role:"INNER_CUT",depth:6}],"a.dxf");
    expect(() => applyDxfContours({...p,...previous},[{candidate:a!,role:"OUTER_CUT",depth:null}],"b.dxf"))
      .toThrow(/operações fora da peça/);
  });
});
