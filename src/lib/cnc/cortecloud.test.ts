import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { isCorteCloudData, parseCorteCloud } from "./cortecloud";

const data = JSON.parse(fs.readFileSync(path.join(__dirname, "__fixtures__/cortecloud-beno.json"), "utf8"));

describe("CorteCloud JSON", () => {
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
