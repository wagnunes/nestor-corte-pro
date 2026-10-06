import { describe, expect, it } from "vitest";
import { buildPixPayload, pixFromOrg } from "./pix";

const PIX = { key: "11999998888", name: "Nestor Corte Pro", city: "São Paulo" };

describe("buildPixPayload", () => {
  it("monta payload BR Code com valor, nome e cidade", () => {
    const p = buildPixPayload(PIX, 149.9);
    expect(p.startsWith("000201")).toBe(true);
    expect(p).toContain("BR.GOV.BCB.PIX");
    expect(p).toContain("011111999998888");
    expect(p).toContain("52040000");
    expect(p).toContain("5303986");
    expect(p).toContain("5406149.90");
    expect(p).toContain("5802BR");
    expect(p).toContain("5916NESTOR CORTE PRO"); // sem acento
    expect(p).toContain("6009SAO PAULO");
    expect(p).toContain("62070503***");
    expect(p).toMatch(/6304[0-9A-F]{4}$/);
  });

  it("omite o valor quando não informado", () => {
    const p = buildPixPayload(PIX, null);
    expect(p).not.toContain("5406");
    expect(p).toMatch(/6304[0-9A-F]{4}$/);
  });

  it("CRC16 muda com o conteúdo", () => {
    expect(buildPixPayload(PIX, 10)).not.toBe(buildPixPayload(PIX, 20));
  });
});

describe("pixFromOrg", () => {
  it("devolve null sem chave", () => {
    expect(pixFromOrg(null)).toBeNull();
    expect(pixFromOrg({ pix: {} })).toBeNull();
    expect(pixFromOrg({ pix: { key: "  " } })).toBeNull();
  });

  it("lê chave e aplica padrões de nome/cidade", () => {
    expect(pixFromOrg({ pix: { key: "a@b.com" } })).toEqual({
      key: "a@b.com",
      name: "NESTOR CORTE PRO",
      city: "SAO PAULO",
    });
  });
});
