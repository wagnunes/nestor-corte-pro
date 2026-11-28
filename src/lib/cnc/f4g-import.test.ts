import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { defaultProject } from "./demo";
import { parseF4g } from "./f4g-import";
import { runNesting } from "./nesting";
import { validateNestingClearances } from "./nesting-validation";

const text = readFileSync(new URL("./__fixtures__/219567.f4g", import.meta.url), "utf8");

describe("importação .f4g", () => {
  it("importa os 14 furos D4;1 Z+5 da peça 215161 como marcações autorizadas de 2 mm", () => {
    const original = readFileSync(new URL("./__fixtures__/215161.f4g", import.meta.url), "utf8");
    const { piece } = parseF4g(original, "215161.f4g");
    expect(piece).toMatchObject({ code: "215161", width: 2557, height: 390, thickness: 15 });
    const holes = piece.operations.filter(op => op.diameter === 4);
    expect(holes).toHaveLength(14);
    for (const op of holes) {
      expect(op).toMatchObject({ type: "BLIND_HOLE", depth: 2, face: "TOP",
        metadata: { format4G81Modifier: 1, format4ZExpression: "+5", format4ZAlgebraic: 5,
          format4G81Unverified: false, format4MarkingDepthDefault: 2, format4MarkingAuthorized: true } });
    }
    expect(holes[0]).toMatchObject({ x: 309.39, y: 55.01, metadata: { line: 47 } });
    expect(holes[13]).toMatchObject({ x: 1587.34, y: 316.01, metadata: { line: 60 } });
    expect(piece.operations.find(op => op.type === "CHANNEL")).toMatchObject({ depth: 8 });
    expect(piece.operations.filter(op => op.type === "THROUGH_HOLE")).toHaveLength(0);
  });
  it("lê medidas, furos e avisa comandos não interpretados", () => {
    const { piece, warnings } = parseF4g(text, "219567.f4g");
    expect(piece).toMatchObject({ code: "219567", width: 451, height: 314, thickness: 15, quantity: 1, material: "NÃO INFORMADO" });
    expect(piece.operations).toHaveLength(7);
    expect(piece.operations[0]).toMatchObject({ type: "CHANNEL", x: -3, y: 292.5, width: 457, height: 7, depth: 8 });
    expect(piece.operations[1]).toMatchObject({ x: 103.5, y: 37, diameter: 4, face: "TOP", type: "BLIND_HOLE", depth: 2, metadata: { format4G81Modifier: 1, format4ZExpression: "+5", format4G81Unverified: false } });
    expect(warnings.filter((w) => w.includes("G81"))).toHaveLength(6);
  });
  it("recusa polegadas", () => {
    expect(() => parseF4g(text.replace("isinch=0", "isinch=1"), "a.f4g")).toThrow(/polegadas/);
  });
  it("não avisa sobre comandos de modo (G17, G40, G42)", () => {
    const { warnings, piece } = parseF4g(
      text.replace("G90G81D4;1X103.5Y37Z+5F2000U0S6000", "G90G42G17G81D4;1X103.5Y37Z+5F2000U0S6000\nG40\nG17"),
      "x.f4g",
    );
    expect(piece.operations.some((op) => op.x === 103.5 && op.metadata["format4G81Modifier"] === 1)).toBe(true);
    expect(warnings.every((w) => w.includes("G81"))).toBe(true);
  });
});

describe("parseF4g 210834 (G100 percursos)", () => {
  it("lê furos com vírgula decimal, corte interno e rebaixos", async () => {
    const { readFileSync } = await import("node:fs");
    const { parseF4g } = await import("./f4g-import");
    const txt = readFileSync(new URL("./__fixtures__/210834.f4g", import.meta.url), "utf8");
    const { piece, warnings } = parseF4g(txt, "210834.f4g");
    const ops = piece.operations;
    const holes = ops.filter((o) => o.type === "BLIND_HOLE" || o.type === "HOLE");
    expect(holes.length).toBe(15);
    expect(holes.filter((h) => h.type === "BLIND_HOLE")).toHaveLength(15);
    expect(holes.filter((h) => h.depth === 2)).toHaveLength(10);
    expect(holes.some((h) => h.x === 1970.5)).toBe(true);
    const inner = ops.filter((o) => o.type === "INNER_CUT");
    expect(inner.length).toBe(1);
    expect(inner[0]!.width).toBeCloseTo(2194, 0);
    const rec = ops.filter((o) => o.type === "RECESS");
    expect(new Set(rec.map((r) => r.depth))).toEqual(new Set([13, 11, 6]));
    expect(warnings.filter((w) => w.includes("G81"))).toHaveLength(10);
  });
});

describe("parseF4g 210758 (linhas comentadas)", () => {
  it("Rebaixo Vidro (G100 L + G210) vira POCKET de 5 mm mesmo comentado", () => {
    const txt = readFileSync(new URL("./__fixtures__/210758.f4g", import.meta.url), "utf8");
    const { piece, warnings } = parseF4g(txt, "210758.f4g");
    expect(piece.operations).toHaveLength(16);
    expect(piece.operations.filter((o) => o.type === "BLIND_HOLE")).toHaveLength(15);
    expect(piece.operations.filter((o) => o.depth === 2)).toHaveLength(10);
    const pocket = piece.operations.find((o) => o.type === "POCKET")!;
    expect(pocket).toMatchObject({ depth: 5, x: 250, y: 98 });
    expect(pocket.metadata?.["name"]).toBe("Rebaixo Vidro");
    expect(warnings.filter((w) => w.includes("G81"))).toHaveLength(10);
  });
});


describe("contorno curvo externo 210665", () => {
  it("reconhece arcos G2.3 como contorno externo mesmo sem alcançar 1360 mm", () => {
    const program = [
      "[header]", "l=1987", "h=1360", "t=15", "isinch=0", "[/header]",
      "G90G42G100T1004X993,5Y0Z(-t-0,2)U0Q1;1;0;20W1;1;0;20",
      "G1X1987Y0Z(-t-0,2)",
      "G1X1987Y1174,118Z(-t-0,2)",
      "G17G2.3X860,397Y1256,505Z(-t-0,2)U1488,119V1100,434W(-t-0,2)",
      "G17G2.3X0Y1250Z(-t-0,2)U444,539V1350,818W(-t-0,2)",
      "G1X0Y0Z(-t-0,2)",
      "G1X993,5Y0Z(-t-0,2)",
    ].join("\n");
    const { piece } = parseF4g(program, "210665.f4g");
    expect(piece.contour).not.toBeNull();
    expect(piece.contour!.length).toBeGreaterThan(20);
    expect(piece.operations.some((op) => op.type === "INNER_CUT")).toBe(false);
  });
});

describe("perímetro F4G com recorte profundo", () => {
  const program = (width: number, height: number, points: [number, number][]) => [
    "[header]", `l=${width}`, `h=${height}`, "t=18", "[/header]",
    ...[...points, points[0]!].map(([x, y], i) =>
      i === 0 ? `G90G41G100X${x}Y${y}Z(-t-0.2)` : `G1X${x}Y${y}`,
    ),
  ].join("\n");

  it("importa o contorno passante abaixo de 75% da caixa e o usa para encaixar a haste", () => {
    const u = parseF4g(program(220, 300, [
      [0, 0], [220, 0], [220, 300], [151, 300], [151, 50], [67, 50], [67, 300], [0, 300],
    ]), "perfil-U.f4g").piece;
    const t = parseF4g(program(180, 190, [
      [43, 0], [103, 0], [103, 150], [180, 150], [180, 190], [0, 190], [0, 150], [43, 150],
    ]), "perfil-T.f4g").piece;
    expect(u.contour).toHaveLength(8);
    expect(t.contour).toHaveLength(8);
    expect([...u.operations, ...t.operations]).toHaveLength(0);

    const settings = defaultProject().settings;
    settings.sheet = { ...settings.sheet, width: 250, height: 382, margin: 15, gap: 12 };
    const pieces = [u, t].map((piece) => ({ ...piece, rotationLocked: true }));
    const result = runNesting(pieces, settings);
    expect(result.sheets).toHaveLength(1);
    expect(result.totalPieces).toBe(2);
    expect(validateNestingClearances(result, settings.sheet, pieces, settings).issues).toHaveLength(0);
  });

  it("preserva como recorte interno um percurso pequeno que só se aproxima dos limites", () => {
    const { piece } = parseF4g(program(220, 300, [
      [1, 140], [110, 1], [219, 140], [110, 299],
    ]), "recorte.f4g");
    expect(piece.contour).toBeNull();
    expect(piece.operations).toHaveLength(1);
    expect(piece.operations[0]?.type).toBe("INNER_CUT");
  });
});

describe("G231 misturado com códigos de modo", () => {
  const header = "[header]\nl=400\nh=800\nt=18\n[/header]\n";
  it("não descarta canal ativo com G17 e G42 na mesma linha", () => {
    const {piece} = parseF4g(header + "G90G42G17G231T1004X-3Y200Z-6U1K406P6R3O0W1S0;20", "mix.f4g");
    expect(piece.operations).toHaveLength(1);
    expect(piece.operations[0]).toMatchObject({type:"CHANNEL",x:-3,y:197,width:406,height:6,depth:6});
  });
  it("continua ignorando comandos de modo isolados", () => {
    const {piece} = parseF4g(header + "G17\nG42\nG40", "modo.f4g");
    expect(piece.operations).toHaveLength(0);
  });
});

describe("canais G231 com rompimento automático da borda", () => {
  const header = "[header]\nl=400\nh=800\nt=18\n[/header]\n";
  it("preserva saída de fresa pelas bordas esquerda e direita", () => {
    const { piece } = parseF4g(header + "G90G231T1004X-10Y20Z-6K420P6", "canal.f4g");
    expect(piece.operations[0]).toMatchObject({type: "CHANNEL", x: -10, y: 17, width: 420, height: 6, depth: 6});
  });
  it("mantém canal ativo fora da peça como operação bloqueante, sem descartá-lo", () => {
    const raw = "G90G231T1004X-100Y20Z-6K20P6";
    const { piece, warnings } = parseF4g(header + raw, "fora.f4g");
    expect(piece.operations).toHaveLength(1);
    expect(piece.operations[0]).toMatchObject({
      type: "CUSTOM",
      metadata: { format4UnsupportedCommand: "G231_OUTSIDE_PIECE", format4RawCommand: raw },
    });
    expect(warnings.some(w => w.includes("pendência bloqueante"))).toBe(true);
  });
  it("mantém G231 ativo desconhecido com comando bruto para diagnóstico", () => {
    const raw = "G90G231T1004X(foo)Y20Z-6K20P6";
    const { piece } = parseF4g(header + raw, "variante.f4g");
    expect(piece.operations).toHaveLength(1);
    expect(piece.operations[0]).toMatchObject({
      type: "CUSTOM",
      metadata: { format4UnsupportedCommand: "G231", format4RawCommand: raw },
    });
  });
});
