import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseF4g } from "./f4g-import";
import { mergeF4gWithSheet, parseF4gSheet } from "./f4g-sheet";

const sheet = readFileSync(new URL("./__fixtures__/lote-felder.xls", import.meta.url), "utf8");
const f4g = readFileSync(new URL("./__fixtures__/219567.f4g", import.meta.url), "utf8");

describe("planilha de lote Felder", () => {
  it("lê 16 linhas e liga ao .f4g", () => {
    const rows = parseF4gSheet(sheet);
    expect(rows.size).toBe(16);
    const row = rows.get("219567")!;
    expect(row.labels["cliente"]).toBe("Carlos Bordin");
    const warnings: string[] = [];
    const p = mergeF4gWithSheet(parseF4g(f4g, "219567.f4g").piece, row, warnings);
    expect(p).toMatchObject({ material: "BRANCO15", name: "1198750-Lateral Dir F0.45T0.45", width: 451, height: 314, quantity: 1 });
    expect(p.module?.number).toBe("2");
    expect(p.operations).toHaveLength(7);
    expect(warnings).toEqual([]);
  });
});

import { readFileSync as readXls } from "node:fs";
import { parseF4gSheetWorkbook as parseWb } from "./f4g-sheet";
import { it as itXls, expect as expectXls } from "vitest";
itXls("lê planilha Excel binária (.xls) do lote", async () => {
  const rows = await parseWb(new Uint8Array(readXls(new URL("./__fixtures__/Talita_Parte_I.xls", import.meta.url))));
  expectXls(rows.size).toBe(428);
  const r = rows.get("225021")!;
  expectXls(r.material).toBe("BETON MATT ARAUCO18");
  expectXls(r.length).toBe(2385);
  expectXls(r.width).toBe(80);
  expectXls(r.labels["peca"]).toBe("194-Lateral");
});
