import { describe, expect, it } from "vitest";
import data from "./__fixtures__/cortecloud-beno.json";
import { isCorteCloudData, parseCorteCloud, splitFunction, splitMaterial } from "./cortecloud";

describe("importador CorteCloud", () => {
  const res = parseCorteCloud(data, "beno.json");
  const ops = res.pieces.flatMap((p) => p.operations);
  it("detecta o formato", () => expect(isCorteCloudData(data)).toBe(true));
  it("lê as 133 peças", () => expect(res.pieces.length).toBe(133));
  it("separa material e espessura", () => expect(splitMaterial("Nuvem 18mm")).toEqual({ name: "Nuvem", thickness: 18 }));
  it("módulo vem do prefixo da function", () => expect(splitFunction("A(LAT_ESQ")).toEqual({ module: "A", name: "LAT_ESQ" }));
  it("importa 316 furos Ø3 e 19 canais 6,7 × 8", () => {
    const holes = ops.filter((o) => o.diameter !== null);
    expect(holes.length).toBe(316);
    expect(holes.every((o) => o.diameter === 3)).toBe(true);
    const ch = ops.filter((o) => o.type === "CHANNEL");
    expect(ch.length).toBe(19);
    expect(ch.every((o) => o.depth === 8 && Math.min(o.width!, o.height!) === 6.7)).toBe(true);
  });
  it("fitas por aresta", () => {
    const p = res.pieces.find((x) => x.code === "1402-PNL")!;
    expect(p.material).toBe("Nuvem");
    expect(p.thickness).toBe(18);
    expect(p.edgeTapes?.top).toBe("Nuvem 0.45mm");
  });
});
