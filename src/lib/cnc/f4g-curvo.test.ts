import { test, expect } from "vitest";
import { parseF4g } from "./f4g-import";

const CURVO = `[header]
l=855
h=302
t=18
isinch=0
[/header]
G90G42G100T1004X427Y302Z(-t-0,2)U0Q1;1;0;20W1;1;0;20
  G1X0Y302
  G1X0Y102
  G17G2.3X102Y0U30,832V28,944
  G1X752Y0
  G17G2.3X854Y102U826,895V32,768
  G1X854Y302
  G1X427Y302`;

test("tampo curvo F4G vira contorno real com arcos de 3 pontos", () => {
  const { piece, warnings } = parseF4g(CURVO, "CURVO_TV.f4g");
  expect(warnings).toEqual([]);
  expect(piece.operations).toHaveLength(0);
  const c = piece.contour!;
  expect(c.length).toBeGreaterThan(20);
  expect(c.some((p) => Math.hypot(p.x - 30.832, p.y - 28.944) < 2)).toBe(true);
  expect(c.some((p) => Math.hypot(p.x - 826.895, p.y - 32.768) < 2)).toBe(true);
  expect(c.every((p) => p.x >= 0 && p.x <= 855 && p.y >= 0 && p.y <= 302)).toBe(true);
  // canto vivo (0,0) não pertence à peça: nenhum ponto perto dele
  expect(c.some((p) => Math.hypot(p.x, p.y) < 20)).toBe(false);
});
