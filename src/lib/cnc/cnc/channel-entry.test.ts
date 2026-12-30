import { expect, it } from "vitest";
import { rectClearPaths } from "./geometry-parser";
import { generateTap } from "./tap-generator";
import { RaizenPostProcessor } from "./raizen-post";
import { TEST_CNC_SETTINGS } from "./test-tools";

it.each([true, false])("CHANNEL vertical repete a entrada por nível (rampa %s)", (rampEnabled) => {
  const paths = rectClearPaths(50, 49.95, 60, 300.45, 6, true)!;
  const { moves } = generateTap([{
    id: "canal", kind: "CHANNEL", layer: "CHANNEL", pieceCode: "2714",
    operationId: "canal", tool: 2, depth: 18.4, zCut: 0.1, diameter: null,
    levels: [9, 0.1], paths,
  }], { ...TEST_CNC_SETTINGS, rampEnabled, rampDistance: 40 }, RaizenPostProcessor);
  const cuts = moves.filter(m => m.g === "G1");
  expect(cuts[0]).toMatchObject({ x: 53, y: 175.2 });
  expect(cuts.filter(m => m.x === 53 && m.y === 297.45).map(m => "z" in m ? m.z : undefined)).toEqual([9, 0.1]);
  expect(moves.filter(m => m.g === "G00" && m.x === 53 && m.y === 175.2 &&
    m.z === TEST_CNC_SETTINGS.safeZ)).toHaveLength(rampEnabled ? 2 : 3);
  const exits = moves.filter((m, i) => m.g === "G1" && moves[i + 1]?.g === "G00");
  const y = rampEnabled ? 135.2 : 175.2;
  expect(exits).toMatchObject([{ x: 53, y, z: 9 }, { x: 53, y, z: 0.1 }]);
});

it("CHANNEL horizontal da largura da fresa cobre ambas as pontas", () => {
  const [path] = rectClearPaths(10, 20, 210, 26, 6, true)!;
  expect(path!.start).toEqual({ x: 110, y: 23 });
  expect(path!.segs).toMatchObject([{ x: 13, y: 23 }, { x: 207, y: 23 }, { x: 110, y: 23 }]);
  expect(rectClearPaths(10, 20, 210, 26, 6)![0]!.start).toEqual({ x: 13, y: 23 });
});

it("reproduz N11–N21 do TAP de referência com rampa de 30 mm", () => {
  const paths = rectClearPaths(29.509, 19.814, 39.509, 519.814, 6, true)!;
  const { lines } = generateTap([{
    id: "canal", kind: "CHANNEL", layer: "CHANNEL", pieceCode: "2714",
    operationId: "canal", tool: 3, depth: 15.1, zCut: -0.1, diameter: null, paths,
  }], {
    ...TEST_CNC_SETTINGS, safeZ: 20.08, rampEnabled: true, rampDistance: 30,
    tools: TEST_CNC_SETTINGS.tools.map(t => t.number === 3 ? { ...t, plungeFeed: 2000 } : t),
  }, RaizenPostProcessor);
  expect(lines.filter(l => /G(?:00|1)X/.test(l)).map(l => l.replace(/^N\d+/, ""))).toEqual([
    "G00X32.509Y269.814",
    "G00X32.509Y269.814Z20.080",
    "G1X32.509Y269.814Z15.000F2000.0",
    "G1X32.509Y239.814Z-0.100",
    "G1X32.509Y22.814Z-0.100F7500.0",
    "G1X36.509Y22.814Z-0.100",
    "G1X36.509Y516.814Z-0.100",
    "G1X32.509Y516.814Z-0.100",
    "G1X32.509Y269.814Z-0.100",
    "G1X32.509Y239.814Z-0.100",
    "G00X32.509Y239.814Z20.080",
  ]);
});
