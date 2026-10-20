import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { isCorteCloudData, parseCorteCloud } from "./cortecloud";

const data = JSON.parse(fs.readFileSync(path.join(__dirname, "__fixtures__/cortecloud-beno.json"), "utf8"));

describe("CorteCloud JSON", () => {
  it("usa o ID único complement numérico como código da peça", () => {
    const { pieces } = parseCorteCloud({ parts: [{ c: 400, l: 800, function: "A(PORTA)", complement: 6245 }] }, "ids.json");
    expect(pieces[0]?.code).toBe("6245");
  });
  it("preserva o ID complement textual, inclusive zeros à esquerda", () => {
    const { pieces } = parseCorteCloud({ parts: [{ c: 400, l: 800, function: "A(PORTA)", complement: "006245" }] }, "ids.json");
    expect(pieces[0]?.code).toBe("006245");
  });
  it("não inventa veio a partir do nome do material quando o arquivo não o informa", () => {
    const r = parseCorteCloud({ parts: [{ c: 400, l: 800, function: "A(X", material: "Freijo Puro 18mm" }] }, "freijo.json");
    expect(r.pieces[0]).toMatchObject({ grainDirection: "unknown", width: 400, height: 800 });
    expect(r.warnings.some((warning) => warning.includes("sentido do veio NÃO INFORMADO"))).toBe(true);
  });
  it("detecta e lê peças, furos e rasgos na face de cima", () => {
    expect(isCorteCloudData(data)).toBe(true);
    const r = parseCorteCloud(data, "beno.json");
    expect(r.pieces.length).toBe(133);
    const ops = r.pieces.flatMap((p) => p.operations);
    expect(ops.filter((o) => o.type === "BLIND_HOLE" || o.type === "THROUGH_HOLE").length).toBe(316);
    expect(ops.filter((o) => o.type === "CHANNEL").length).toBe(19);
    expect(ops.every((o) => o.face === "TOP")).toBe(true);
    expect(r.pieces[0]!.material).toBe("Nuvem 18mm");
    expect(r.pieces[0]!.thickness).toBe(18);
  });
});

describe("CorteCloud rasgo", () => {
  it("mede a distância do rasgo a partir da borda de baixo (y = distance)", () => {
    const r = parseCorteCloud({ parts: [{ quantity: 1, c: 400, l: 800, function: "A(X", c1: "", c2: "", l1: "", l2: "", material: "Nuvem 15mm", machining: { furrowMachining: { face: "i", depth: 8, width: 6.7, distance: 15 }, verticalDrills: [], horizontalDrills: [] } }] }, "t.json");
    const ch = r.pieces[0]!.operations.find((o) => o.type === "CHANNEL")!;
    const lo = ch.y!;
    expect(lo).toBe(15);
  });
});

describe("CorteCloud startSide=1 (dobradiças)", () => {
  it("troca X↔Y dos furos Ø35 quando a usinagem vem girada", () => {
    const data = { parts: [{ quantity: 1, c: 430, l: 833, function: "!PTA", complement: "P1", c1: "", material: "Nuvem 18mm",
      machining: { x: 833, y: 430, startSide: 1, verticalDrills: [
        { x: 100, y: 21.5, diameter: 35, depth: 12, face: "i" },
        { x: 733, y: 21.5, diameter: 35, depth: 12, face: "i" } ] } }] };
    const { pieces } = parseCorteCloud(data, "t.json");
    const p = pieces[0]!;
    const hs = p.operations.filter((o) => o.diameter === 35);
    for (const h of hs) {
      expect(h.x!).toBeGreaterThanOrEqual(0); expect(h.x!).toBeLessThanOrEqual(p.width!);
      expect(h.y!).toBeGreaterThanOrEqual(0); expect(h.y!).toBeLessThanOrEqual(p.height!);
    }
    expect(hs.map((h) => [h.x, h.y])).toEqual([[21.5, 100], [21.5, 733]]);
  });
});
