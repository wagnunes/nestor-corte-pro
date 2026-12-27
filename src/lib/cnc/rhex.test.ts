import { describe, expect, it } from "vitest";
import fixture from "./__fixtures__/smart-gourmet.rhex.json";
import { detectRhexScale, isRhexData, parseRhex, parseRhexBatch } from "./rhex";
import { applyImportedSheet } from "./import-sheet";
import { defaultProject } from "./demo";
import { runNesting } from "./nesting";
import { generateFullPlanDxf, generatePieceDxf } from "./dxf";
import { parseDxf } from "./dxf-parse";
import { selectFormat4FaceAHoles } from "./format4-face-a-holes";
import { evaluateManufacturingGate } from "./manufacturing-gate";
import { exportSheetTap } from "./cnc/cnc-exporter";

const res = () => parseRhex(fixture, "1_SANDRO_1_GOURMET_SMART.rhex");

describe("importação de arquivo .rhex (SMART)", () => {
  it("mantém o chanfro 45GINF pendente sem converter a linha de referência em corte externo", () => {
    const result = parseRhex({
      Materials: [{ Code: "7002", Description: "BRANCO_TX_15MM", XLength: 2750, YLength: 1840, Thickness: 15.5 }],
      Parts: [{
        ClientCode: "1394", MaterialCode: "7002", Description: "PNL", Quantity: 1,
        XLength: 1000, YLength: 70, Contours: null,
        LabelData: {
          smart_04: { Description: "Roteiro", Value: "Lam4L-45GINF(0)" },
          smart_14: { Description: "ID_Unico", Value: "1394" },
        },
        Jobs: [{
          Face: "Upper", Depth: 0, ToolDiameter: 0, Cross: true, Strategy: "Center",
          Vertices: [{ X: 0, Y: 0 }, { X: 1000, Y: 0 }],
        }],
      }],
    }, "mao-amiga.rhex");
    const piece = result.pieces[0]!;
    expect(piece.contour).toBeNull();
    expect(piece.operations).toEqual([expect.objectContaining({
      type: "CUSTOM", depth: null, tool: null,
      metadata: expect.objectContaining({ rhexMachining: "45GINF", bevelAngle: 45, rhexBevelReference: expect.any(String) }),
    })]);
    const settings = defaultProject().settings;
    const nesting = runNesting(result.pieces, settings);
    const gate = evaluateManufacturingGate({ pieces: result.pieces, settings, nesting });
    expect(gate.blockers).toContainEqual(expect.objectContaining({
      code: "VBIT_BEVEL_PENDING", pieceCode: "1394", operationId: piece.operations[0]!.id,
    }));
    const tap = exportSheetTap(nesting.sheets[0]!, result.pieces, settings);
    expect(tap.text).toBeNull();
    expect(tap.ops.some((operation) => operation.operationId === piece.operations[0]!.id)).toBe(false);
  });
  it("reconhece o formato", () => {
    expect(isRhexData(fixture)).toBe(true);
    expect(isRhexData([{ ID_UNICO: "1" }])).toBe(false);
    expect(isRhexData({ Parts: [] })).toBe(false);
  });

  it("lê todas as peças com material, espessura e quantidade reais", () => {
    const r = res();
    expect(r.pieces).toHaveLength(56);
    expect(r.client).toBe("SANDRO");
    expect(r.environment).toBe("1_GOURMET");
    const fundo = r.pieces[0]!;
    expect(fundo.width).toBe(1183);
    expect(fundo.height).toBe(741.5);
    expect(fundo.thickness).toBe(6);
    expect(fundo.material).toBe("Branco TX 6mm");
    // FUNDO 6mm: o arquivo grava o nome do material nas 4 bordas → nenhuma fita real
    expect(fundo.edgeBanding).toEqual({ top: false, bottom: false, left: false, right: false });

    expect(r.pieces.every((p) => p.thickness !== null && p.width !== null && p.height !== null)).toBe(true);
  });

  it("converte furos (Radius) e rasgos (XLength/YLength) em operações", () => {
    const r = res();
    const ops = r.pieces.flatMap((p) => p.operations);
    const furos = ops.filter((o) => o.diameter !== null);
    const rasgos = ops.filter((o) => o.width !== null && o.height !== null && o.type !== "OUTER_CUT");
    expect(furos.length).toBe(180);
    expect(rasgos.length).toBe(15);
    // painel modelado do arquivo real: contorno especial importado como OUTER_CUT
    const modelado = r.pieces.find((p) => p.name.includes("PNL_MODELADO"))!;
    expect(modelado.contour!.length).toBeGreaterThan(4);
    expect(modelado.operations.some((o) => o.type === "OUTER_CUT")).toBe(true);
    expect(furos.every((o) => o.diameter! > 0 && o.depth !== null)).toBe(true);
    expect(furos.some((o) => o.type === "THROUGH_HOLE")).toBe(true);
    // rasgo 758 × 7 profundidade 8 → canal em X, canto inferior-esquerdo do AABB
    const canal = rasgos.find((o) => o.width === 758 && o.height === 7)!;
    expect(canal.type).toBe("CHANNEL");
    expect(canal.depth).toBe(8);
    expect(canal.angle).toBe(0);
    expect(canal.x).toBeCloseTo(375 - 758 / 2, 6);
    expect(canal.y).toBeCloseTo(561.5 - 3.5, 6);
    // contorno derivado do polígono não declara face no arquivo (permanece "unknown")
    expect(
      ops.filter((o) => o.metadata["contour"] !== true).every((o) => o.face === "TOP" || o.face === "BOTTOM"),
    ).toBe(true);
  });

  it("aplica a chapa predominante às configurações (X menor = 1840, Y maior = 2750)", () => {
    const r = res();
    expect(r.sheet.thickness).toBe(15);
    const settings = applyImportedSheet(defaultProject().settings, r.sheet, "Branco TX 15mm");
    expect(settings.sheet.width).toBe(1840);
    expect(settings.sheet.height).toBe(2750);
    expect(settings.sheet.thickness).toBe(15);
    expect(settings.sheet.material).toBe("Branco TX 15mm");
  });

  it("gera nesting e DXF válidos a partir do arquivo importado", () => {
    const r = res();
    const settings = applyImportedSheet(defaultProject().settings, r.sheet, r.pieces[0]!.material);
    const nesting = runNesting(r.pieces, settings);
    expect(nesting.sheets.length).toBeGreaterThan(0);
    const dxf = generateFullPlanDxf(nesting.sheets, r.pieces, settings);
    expect(dxf).toContain("AC1009");
    expect(dxf).not.toMatch(/NaN|Infinity|undefined/);
    expect(dxf.trimEnd().endsWith("EOF")).toBe(true);
  });
});

describe("face do Job SMART e rastreabilidade para F4Integrate", () => {
  const data=(faces:unknown[])=>({
    Materials:[{Code:"M1",Description:"MDF 15mm",Thickness:15,XLength:1840,YLength:2750}],
    Parts:[{MaterialCode:"M1",Description:"FACE_TEST",XLength:800,YLength:400,Quantity:1,
      Jobs:faces.map((face,i)=>({Face:face,Depth:7,Radius:1.5,CenterX:50+i*25,CenterY:70}))}],
  });
  it("converte somente rótulos explícitos de face, preservando o original",()=>{
    const res=parseRhex(data(["Upper","Superior","Inferior","Lower"]), "faces.rhex");
    expect(res.pieces[0]?.operations.map(o=>o.face)).toEqual(["TOP","TOP","BOTTOM","BOTTOM"]);
    expect(res.pieces[0]?.operations.map(o=>o.metadata["rhexRawFace"])).toEqual(["Upper","Superior","Inferior","Lower"]);
    expect(res.pieces[0]?.operations.map(o=>o.metadata["rhexJobIndex"])).toEqual([0,1,2,3]);
  });
  it("preserva Top e Bottom como bordas e mantém Upper e Under no plano de face", () => {
    const { pieces } = parseRhex(data(["Top", "Bottom", "Upper", "Under"]), "travessas.rhex");
    const piece = pieces[0]!;
    expect(piece.rhexEdgeHoles).toEqual([
      { edge: "FRONT", jobIndex: 0, x: 50, y: 70, diameter: 3, depth: 7 },
      { edge: "BACK", jobIndex: 1, x: 75, y: 70, diameter: 3, depth: 7 },
    ]);
    expect(piece.operations.map((op) => op.face)).toEqual(["TOP", "BOTTOM"]);
    expect(piece.operations.map((op) => op.metadata["rhexJobIndex"])).toEqual([2, 3]);
  });
  it("protege a exportação de projetos antigos que gravaram Top como face", () => {
    const { pieces } = parseRhex(data(["Upper"]), "travessas.rhex");
    const piece = pieces[0]!;
    piece.operations[0]!.metadata["rhexRawFace"] = "Top";
    const settings = defaultProject().settings;
    const nesting = runNesting(pieces, settings);
    const gate = evaluateManufacturingGate({ pieces, settings, nesting });
    expect(gate.blockers).toContainEqual(expect.objectContaining({ code: "RHEX_EDGE_REIMPORT" }));
    expect(parseDxf(generatePieceDxf(piece)).entities.some((e) => e.type === "CIRCLE")).toBe(false);
    expect(selectFormat4FaceAHoles(pieces).selectedDrillCount).toBe(0);
    const tap = exportSheetTap(nesting.sheets[0]!, pieces, settings);
    expect(tap.text).toBeNull();
    expect(tap.ops.some((o) => o.kind === "DRILL")).toBe(false);
  });
  it("ignora furos Left e Right na IMPORTAÇÃO, preservando somente Upper",()=>{
    const result=parseRhex(data(["Left","Right","Upper"]), "cozinha.rhex");
    const ops=result.pieces[0]!.operations;
    expect(ops).toHaveLength(1);
    expect(ops.map(o=>o.face)).toEqual(["TOP"]);
    expect(ops.map(o=>o.metadata["rhexLateralFace"])).toEqual([null]);
    expect(ops.map(o=>o.metadata["rhexRawFace"])).toEqual(["Upper"]);
    expect(ops.map(o=>o.metadata["rhexJobIndex"])).toEqual([2]);
    expect(result.warnings.filter(w=>w.includes("ignorado na importação RHEX"))).toHaveLength(2);
    expect(result.warnings.some(w=>w.includes("lateral ESQUERDA"))).toBe(true);
    expect(result.warnings.some(w=>w.includes("lateral DIREITA"))).toBe(true);
    expect(result.warnings.some(w=>w.includes("face RHEX não reconhecida"))).toBe(false);
    expect(result.structure).toContain("furos laterais ignorados (2)");
    expect(result.structure).toContain("furos (1)");
  });
  it("ignora os quatro furos das faces ESQUERDO/DIREITO destacados no RHEX, mantendo os superiores e o canal",()=>{
    // Exemplo observado na imagem: duas furações Ø3 P10 em cada borda,
    // duas furações superiores Ø3 P15.5 e uma fresagem superior.
    const fixture={
      Materials:[{Code:"M1",Description:"BRANCO_TX_15MM",Thickness:15.5,XLength:1840,YLength:2750}],
      Parts:[{MaterialCode:"M1",Description:"C_BASE_SUP",XLength:676,YLength:400,
        Quantity:1,Jobs:[
          {Face:"Upper",Radius:1.5,Depth:15.5,CenterX:150,CenterY:392.3},
          {Face:"Upper",Radius:1.5,Depth:15.5,CenterX:526,CenterY:392.3},
          {Face:"Left",Radius:1.5,Depth:10,CenterX:7.7,CenterY:350},
          {Face:"Left",Radius:1.5,Depth:10,CenterX:7.7,CenterY:30},
          {Face:"Right",Radius:1.5,Depth:10,CenterX:7.7,CenterY:350},
          {Face:"Right",Radius:1.5,Depth:10,CenterX:7.7,CenterY:30},
          {Face:"Upper",XLength:676,YLength:7,Depth:8,CenterX:338,CenterY:381.5},
        ]}],
    };
    const unchanged=JSON.stringify(fixture);
    const result=parseRhex(fixture,"captura.rhex");
    const operations=result.pieces[0]!.operations;
    expect(operations).toHaveLength(3);
    expect(operations.filter(o=>o.diameter===3 && o.face==="TOP")).toHaveLength(2);
    expect(operations.filter(o=>o.type==="CHANNEL" && o.face==="TOP")).toHaveLength(1);
    expect(operations.every(o=>o.metadata["rhexLateralFace"]===null)).toBe(true);
    expect(operations.map(o=>o.metadata["rhexJobIndex"])).toEqual([0,1,6]);
    expect(result.warnings.filter(w=>w.includes("ignorado na importação RHEX"))).toHaveLength(4);
    expect(result.structure).toContain("furos (2)");
    expect(result.structure).toContain("furos laterais ignorados (4)");
    expect(JSON.stringify(fixture)).toBe(unchanged);
  });
  it("mantém usinagens não-furo das laterais para revisão, sem transformar em TOP",()=>{
    const fixture={
      Materials:[{Code:"M1",Description:"MDF",Thickness:15,XLength:1840,YLength:2750}],
      Parts:[{MaterialCode:"M1",XLength:600,YLength:400,Quantity:1,
        Jobs:[
          {Face:"Left",XLength:150,YLength:7,Depth:5,CenterX:200,CenterY:80},
          {Face:"Right",Radius:1.5,Depth:10,CenterX:10,CenterY:40},
        ]}],
    };
    const result=parseRhex(fixture,"lado.rhex");
    expect(result.pieces[0]!.operations).toHaveLength(1);
    expect(result.pieces[0]!.operations[0]?.type).toBe("CHANNEL");
    expect(result.pieces[0]!.operations[0]?.face).toBe("unknown");
    expect(result.warnings.some(w=>w.includes("usinagem lateral LEFT")&&w.includes("mantida"))).toBe(true);
    expect(result.structure).toContain("furos laterais ignorados (1)");
  });
  it("não presume TOP quando a face está ausente ou tem código desconhecido",()=>{
    const res=parseRhex(data([undefined,"SIDE_A",1]),"unknown.rhex");
    const ops=res.pieces[0]!.operations;
    expect(ops.map(o=>o.face)).toEqual(["unknown","unknown","unknown"]);
    expect(ops.map(o=>o.metadata["rhexRawFace"])).toEqual([null,"SIDE_A",null]);
    expect(res.warnings.filter(w=>w.includes("face RHEX não reconhecida"))).toHaveLength(3);
  });
});

describe("detecção automática de unidade / escala", () => {
  const make = (dims: [number, number][], thickness: number) => ({
    Materials: [{ Code: "M1", Description: "MDF", Thickness: thickness, XLength: 1840, YLength: 2750 }],
    Parts: dims.map(([x, y], i) => ({
      MaterialCode: "M1",
      Description: `P${i}`,
      Quantity: 1,
      XLength: x,
      YLength: y,
      Jobs: [{ Face: "Upper", Depth: thickness, CenterX: x / 2, CenterY: y / 2, Radius: 4 }],
    })),
  });

  it("mantém arquivos já em mm", () => {
    const s = detectRhexScale(fixture);
    expect(s.factor).toBe(1);
    expect(s.unit).toBe("mm");
  });

  it("converte centímetros para milímetros em todas as medidas", () => {
    const data = make([[70, 120], [30, 60], [45, 90]], 1.5);
    expect(detectRhexScale(data).unit).toBe("cm");
    const r = parseRhex(data, "cm.rhex");
    expect(r.pieces[0]!.width).toBe(700);
    expect(r.pieces[0]!.height).toBe(1200);
    expect(r.pieces[0]!.thickness).toBe(15);
    expect(r.sheet.thickness).toBe(15);
    const hole = r.pieces[0]!.operations[0]!;
    expect(hole.diameter).toBe(80);
    expect(hole.x).toBe(350);
    expect(hole.depth).toBe(15);
    expect(r.warnings.some((w) => w.includes("cm"))).toBe(true);
  });

  it("converte metros e décimos de milímetro", () => {
    expect(detectRhexScale(make([[0.7, 1.2], [0.3, 0.6]], 0.015)).unit).toBe("m");
    expect(detectRhexScale(make([[7000, 12000], [3000, 6000]], 150)).unit).toBe("0.1mm");
  });
});

describe("importação em lote de vários .rhex", () => {
  it("consolida peças, espessuras e chapa de todos os arquivos", () => {
    const single = res();
    const batch = parseRhexBatch([
      { data: fixture, name: "a.rhex" },
      { data: fixture, name: "b.rhex" },
    ]);
    expect(batch.pieces).toHaveLength(single.pieces.length * 2);
    expect(new Set(batch.pieces.map((p) => p.id)).size).toBe(batch.pieces.length);
    expect(batch.sheet.thickness).toBe(15);
    expect(batch.sheet.width).toBe(single.sheet.width);
    expect(batch.structure[0]).toBe("arquivos (2)");
    const settings = applyImportedSheet(defaultProject().settings, batch.sheet, null);
    const nesting = runNesting(batch.pieces, settings);
    expect(nesting.sheets.length).toBeGreaterThan(single.pieces.length > 0 ? 0 : -1);
    const dxf = generateFullPlanDxf(nesting.sheets, batch.pieces, settings);
    expect(dxf).not.toMatch(/NaN|Infinity|undefined/);
  });

  it("ignora arquivos vazios e retorna o único válido", () => {
    const batch = parseRhexBatch([
      { data: { Parts: [] }, name: "vazio.rhex" },
      { data: fixture, name: "ok.rhex" },
    ]);
    expect(batch.pieces).toHaveLength(56);
  });
});

describe("fitas de borda reais (evita fita onde não existe)", () => {
  it("aceita apenas bordas com fita declarada (espessura de rolo)", () => {
    const r = res();
    const lat = r.pieces.find((p) => p.name.includes("LAT_ESQ"))!;
    // "Branco 0.45mm" nas 3 bordas + "Ameixa Negra 0.45mm" no frente → 4 fitas reais
    expect(lat.edgeBanding).toEqual({ top: true, bottom: true, left: true, right: true });

    const gav = r.pieces.find((p) => p.name.includes("LAT_GAV_DIR"))!;
    // Left/Right/Top = "Branco TX" (material) → sem fita; Bottom = "Branco 0.45mm" → fita
    expect(gav.edgeBanding).toEqual({ top: false, bottom: true, left: false, right: false });

    const total = r.pieces.reduce(
      (n, p) => n + Object.values(p.edgeBanding).filter(Boolean).length,
      0,
    );
    expect(total).toBe(50); // 40 "Branco 0.45mm" + 10 "Ameixa Negra 0.45mm"
    expect(r.warnings.some((w) => w.includes('Fita "Branco TX" ignorada'))).toBe(true);
    expect(r.structure.some((s) => s.startsWith("fitas ("))).toBe(true);
  });

  it("mantém fitas sem espessura quando o arquivo não declara nenhuma", () => {
    const data = {
      Materials: [{ Code: "M1", Description: "Branco TX 15mm", Thickness: 15, XLength: 1840, YLength: 2750 }],
      Parts: [
        {
          MaterialCode: "M1",
          Description: "P1",
          Quantity: 1,
          XLength: 700,
          YLength: 400,
          Borders: { Left: "Fita Carvalho", Right: "Branco TX", Top: "", Bottom: "SEM FITA" },
        },
      ],
    };
    const r = parseRhex(data, "legacy.rhex");
    expect(r.pieces[0]!.edgeBanding).toEqual({ top: false, bottom: false, left: true, right: false });
  });
});

describe("usinagem de contorno (.rhex)", () => {
  const part = (contour: unknown, jobs: unknown[] = []) => ({
    Materials: [{ Code: "M1", Description: "MDF Branco 15mm", XLength: 2750, YLength: 1850, Thickness: 15 }],
    Parts: [
      {
        MaterialCode: "M1",
        Description: "Tampo curvo",
        Module: "MOD1",
        Quantity: 1,
        XLength: 800,
        YLength: 400,
        Borders: {},
        Contour: contour,
        Jobs: jobs,
      },
    ],
  });

  it("lê Contours do SMART com o mesmo perímetro e as mesmas operações de Contour", () => {
    const outline = { Vertices: [
      { X: 0, Y: 0 }, { X: 270, Y: 0 }, { X: 270, Y: 95 },
      { X: 400, Y: 145, Curve: true }, { X: 620, Y: 95 },
      { X: 620, Y: 0 }, { X: 800, Y: 0 }, { X: 800, Y: 400 }, { X: 0, Y: 400 },
    ] };
    const holes = [{ Face: "Upper", Radius: 7.5, Depth: 12, CenterX: 40, CenterY: 40, Cross: false }];
    const legacy = parseRhex(part(outline, holes), "singular.rhex").pieces[0]!;
    const modern = part(null, holes);
    const plural = parseRhex({ ...modern, Parts: [{ ...modern.Parts[0], Contours: [outline] }] }, "plural.rhex").pieces[0]!;
    expect(plural.contour!.length).toBeGreaterThan(outline.Vertices.length);
    expect(plural.contour).toEqual(legacy.contour);
    expect(plural.operations.map(({ id, pieceId, ...operation }) => operation))
      .toEqual(legacy.operations.map(({ id, pieceId, ...operation }) => operation));
    expect(plural.operations.map(({ type }) => type)).toEqual(["BLIND_HOLE", "OUTER_CUT"]);
  });

  it("avisa sobre vários anéis sem identificação e evita gerar um percurso de contorno retangular", () => {
    const ring = { Vertices: [{ X: 0, Y: 0 }, { X: 800, Y: 0 }, { X: 800, Y: 400 }, { X: 0, Y: 400 }] };
    const detail = { Vertices: [{ X: 50, Y: 50 }, { X: 80, Y: 50 }, { X: 80, Y: 80 }, { X: 50, Y: 80 }] };
    const data = part(null, [{ Strategy: "Contour" }]);
    const result = parseRhex({ ...data, Parts: [{ ...data.Parts[0], Contours: [ring, detail] }] }, "ambíguo.rhex");
    expect(result.pieces[0]!.contour).toBeNull();
    expect(result.pieces[0]!.operations).toHaveLength(0);
    expect(result.warnings.some((warning) => warning.includes("Contours sem perímetro externo identificável"))).toBe(true);
  });

  it("ignora contorno igual ao retângulo da peça", () => {
    const r = parseRhex(
      part({
        Vertices: [
          { X: 0, Y: 0 },
          { X: 800, Y: 0 },
          { X: 800, Y: 400 },
          { X: 0, Y: 400 },
          { X: 0, Y: 0 },
        ],
      }),
      "rect.rhex",
    );
    expect(r.pieces[0]!.contour).toBeNull();
    expect(r.pieces[0]!.operations).toHaveLength(0);
  });

  it("importa contorno especial como OUTER_CUT com polígono e normaliza a origem", () => {
    const r = parseRhex(
      part({
        Vertices: [
          { X: 100, Y: 100 },
          { X: 900, Y: 100 },
          { X: 900, Y: 300 },
          { X: 500, Y: 500, Curve: true },
          { X: 100, Y: 300 },
        ],
      }),
      "curvo.rhex",
    );
    const piece = r.pieces[0]!;
    // vértice marcado como curva gera curva suave (polilinha densa)
    expect(piece.contour!.length).toBeGreaterThan(5);
    expect(piece.contour![0]).toEqual({ x: 0, y: 0 });
    expect(piece.contour!.some((p) => p.y > 300 && p.y < 400)).toBe(true);
    const op = piece.operations.find((o) => o.type === "OUTER_CUT")!;
    expect(op.metadata["contour"]).toBe(true);
    expect(op.depth).toBe(15);
    expect(String(op.metadata["points"]).split(" ").length).toBe(piece.contour!.length);
    expect(r.structure.some((s) => s.startsWith("contornos (1)"))).toBe(true);
  });

  it("converte Bulge em arco circular suave no contorno", () => {
    const r = parseRhex(
      part({
        Vertices: [
          { X: 0, Y: 0 },
          { X: 800, Y: 0 },
          { X: 800, Y: 400, Bulge: 0.5 },
          { X: 0, Y: 400 },
        ],
      }),
      "arco.rhex",
    );
    const contour = r.pieces[0]!.contour!;
    expect(contour.length).toBeGreaterThan(10);
    // o arco sai da reta X=800 entre os vértices (0,0)-(800,400)
    expect(contour.some((p) => p.x > 800.5)).toBe(true);
    expect(contour.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
  });

  it("preserva retas e limita cada curva ao trecho declarado pelo SMART", () => {
    const r = parseRhex(
      part({
        Vertices: [
          { Curve: false, X: 0, Y: 0 },
          { Curve: false, X: 0, Y: 400 },
          { Curve: true, X: 0, Y: 400 },
          { Curve: true, X: 29.3, Y: 470.7 },
          { Curve: true, X: 100, Y: 500 },
          { Curve: false, X: 100, Y: 500 },
          { Curve: false, X: 1000, Y: 500 },
          { Curve: true, X: 1000, Y: 500 },
          { Curve: true, X: 919.5, Y: 250 },
          { Curve: true, X: 1000, Y: 0 },
          { Curve: false, X: 1000, Y: 0 },
          { Curve: true, X: 1000, Y: 0 },
          { Curve: true, X: 500, Y: 130.5 },
          { Curve: true, X: 0, Y: 0 },
          { Curve: false, X: 0, Y: 0 },
        ],
      }),
      "perfil-smart.rhex",
    );
    const contour = r.pieces[0]!.contour!;
    expect(contour.length).toBeGreaterThan(30);
    expect(contour.every((p) => p.x >= 0 && p.x <= 1000 && p.y >= 0 && p.y <= 500)).toBe(true);
    expect(contour.filter((p) => p.y === 500).some((p) => p.x === 100)).toBe(true);
    expect(contour.filter((p) => p.y === 500).some((p) => p.x === 1000)).toBe(true);
    expect(contour.some((p) => p.x < 1000 && p.x > 919.5 && p.y > 0 && p.y < 500)).toBe(true);
    expect(contour.some((p) => p.y > 0 && p.y < 130.5 && p.x > 0 && p.x < 1000)).toBe(true);
    // Os três trechos do arquivo real são arcos circulares, não splines livres.
    // Arco esquerdo: centro (100, 400), raio 100.
    const leftArc = contour.filter((p) => p.x <= 100.01 && p.y >= 399.99);
    expect(leftArc.length).toBeGreaterThan(10);
    expect(leftArc.every((p) => Math.abs(Math.hypot(p.x - 100, p.y - 400) - 100) < 0.25)).toBe(true);
    // Arco inferior: simétrico e sem ondulação, com ponto máximo em X=500.
    const bottomArc = contour.filter((p) => p.y >= 0 && p.y <= 130.51 && p.x >= 0 && p.x <= 1000);
    const peak = bottomArc.reduce((best, p) => (p.y > best.y ? p : best), bottomArc[0]!);
    expect(peak.x).toBeCloseTo(500, 0);
    expect(peak.y).toBeCloseTo(130.5, 0);
  });


  it("aproveita o Job de contorno (antes descartado) com ferramenta e profundidade", () => {
    const r = parseRhex(
      part(
        {
          Vertices: [
            { X: 0, Y: 0 },
            { X: 800, Y: 0 },
            { X: 800, Y: 400 },
            { X: 300, Y: 400 },
            { X: 300, Y: 200 },
            { X: 0, Y: 200 },
          ],
        },
        [{ Face: "Upper", Strategy: "Contour", ToolDiameter: 8, Depth: 15, Cross: true }],
      ),
      "job.rhex",
    );
    const ops = r.pieces[0]!.operations.filter((o) => o.type === "OUTER_CUT");
    expect(ops).toHaveLength(1);
    expect(ops[0]!.tool).toBe("Ø8");
    expect(ops[0]!.depth).toBe(15);
    expect(ops[0]!.face).toBe("TOP");
    expect(r.warnings.some((w) => w.includes("sem geometria reconhecível"))).toBe(false);
  });

  it("converte o contorno para mm quando o arquivo está em cm", () => {
    const data = {
      Materials: [{ Code: "M1", Description: "MDF 15mm", XLength: 275, YLength: 185, Thickness: 1.5 }],
      Parts: Array.from({ length: 4 }, () => ({
        MaterialCode: "M1",
        Description: "Lateral curva",
        Quantity: 1,
        XLength: 80,
        YLength: 40,
        Borders: {},
        Contour: {
          Vertices: [
            { X: 0, Y: 0 },
            { X: 80, Y: 0 },
            { X: 80, Y: 40 },
            { X: 30, Y: 40 },
            { X: 30, Y: 20 },
            { X: 0, Y: 20 },
          ],
        },
        Jobs: [],
      })),
    };
    const r = parseRhex(data, "cm.rhex");
    expect(detectRhexScale(data).unit).toBe("cm");
    expect(r.pieces[0]!.contour!.some((p) => p.x === 800 && p.y === 0)).toBe(true);
  });

  it("exporta o perfil de contorno no DXF do plano", () => {
    const r = parseRhex(
      part({
        Vertices: [
          { X: 0, Y: 0 },
          { X: 800, Y: 0 },
          { X: 800, Y: 400 },
          { X: 300, Y: 400 },
          { X: 300, Y: 200 },
          { X: 0, Y: 200 },
        ],
      }),
      "perfil.rhex",
    );
    const project = defaultProject();
    const nesting = runNesting(r.pieces, project.settings);
    const dxf = generateFullPlanDxf(nesting.sheets, r.pieces, project.settings);
    expect(dxf).toContain("01_CORTE");
    // 6 vértices do contorno da peça no lugar do retângulo
    const vertices = dxf.split("VERTEX").length - 1;
    expect(vertices).toBeGreaterThanOrEqual(6);
  });
});

describe("arcos consecutivos do SMART (tampo com duas curvas)", () => {
  it("mantém cada curva como arco circular exato no contorno e no DXF da peça", async () => {
    const tampo = (await import("./__fixtures__/tampo-arcos.rhex.json")).default;
    const { generatePieceDxf } = await import("./dxf");
    const piece = parseRhex(tampo, "tampo.rhex").pieces[0]!;
    const c = piece.contour!;
    // Arco superior: centro (722.3, 2461.94), raio 1742.04
    const top = c.filter((p) => p.y > 719 && p.x > 1 && p.x < 1206);
    expect(top.length).toBeGreaterThan(20);
    expect(top.every((p) => Math.abs(Math.hypot(p.x - 722.3, p.y - 2461.9393) - 1742.0393) < 0.3)).toBe(true);
    // Arco direito: centro (1729.28, 438.35), raio 522.68
    const onTop = (p: { x: number; y: number }) => Math.abs(Math.hypot(p.x - 722.3, p.y - 2461.9393) - 1742.0393) < 0.3;
    const onRight = (p: { x: number; y: number }) => Math.abs(Math.hypot(p.x - 1729.278, p.y - 438.35) - 522.678) < 0.3;
    const right = c.filter((p) => p.x > 1206 && p.y > 1 && p.y < 875);
    expect(right.filter(onRight).length).toBeGreaterThan(20);
    expect(right.every((p) => onRight(p) || onTop(p))).toBe(true);
    expect((generatePieceDxf(piece).match(/VERTEX/g) ?? []).length).toBe(c.length);
  });
});
