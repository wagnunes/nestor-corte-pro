import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { isCorteCloudData, parseCorteCloud } from "./cortecloud";

const data = JSON.parse(fs.readFileSync(path.join(__dirname, "__fixtures__/cortecloud-beno.json"), "utf8"));

describe("CorteCloud JSON", () => {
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
    expect(r.pieces[0]!.material).toBe("Nuvem");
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
