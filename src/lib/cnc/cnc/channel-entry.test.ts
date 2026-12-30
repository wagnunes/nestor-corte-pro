import { expect, it } from "vitest";
import { rectClearPaths } from "./geometry-parser";
import { generateTap } from "./tap-generator";
import { RaizenPostProcessor } from "./raizen-post";
import { TEST_CNC_SETTINGS } from "./test-tools";

it.each([true, false])("CHANNEL vertical inicia e termina cada nível no centro (rampa %s)", (rampEnabled) => {
  const paths = rectClearPaths(50, 49.95, 60, 300.45, 6, true)!;
  const { moves } = generateTap([{
    id: "canal", kind: "CHANNEL", layer: "CHANNEL", pieceCode: "2714",
    operationId: "canal", tool: 2, depth: 18.4, zCut: 0.1, diameter: null,
    levels: [9, 0.1], paths,
  }], { ...TEST_CNC_SETTINGS, rampEnabled, rampDistance: 40 }, RaizenPostProcessor);
  const cuts = moves.filter(m => m.g === "G1");
  expect(cuts[0]).toMatchObject({ x: 55, y: 175.2 });
  expect(cuts.filter(m => m.x === 53 && m.y === 297.45).map(m => m.z)).toEqual([9, 0.1]);
  expect(moves.filter(m => m.g === "G00" && m.x === 55 && m.y === 175.2 &&
    m.z === TEST_CNC_SETTINGS.safeZ)).toHaveLength(3);
  const exits = moves.filter((m, i) => m.g === "G1" && moves[i + 1]?.g === "G00");
  expect(exits).toMatchObject([{ x: 55, y: 175.2, z: 9 }, { x: 55, y: 175.2, z: 0.1 }]);
});

it("CHANNEL horizontal da largura da fresa cobre ambas as pontas", () => {
  const [path] = rectClearPaths(10, 20, 210, 26, 6, true)!;
  expect(path!.start).toEqual({ x: 110, y: 23 });
  expect(path!.segs).toMatchObject([{ x: 13, y: 23 }, { x: 207, y: 23 }, { x: 110, y: 23 }]);
  expect(rectClearPaths(10, 20, 210, 26, 6)![0]!.start).toEqual({ x: 13, y: 23 });
});
