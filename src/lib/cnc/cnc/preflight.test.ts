import { describe, expect, it } from "vitest";
import { estimateMachining, formatDuration } from "./preflight";
import type { CncMove } from "./types";

describe("estimativa de usinagem", () => {
  it("soma G00 no rápido e G1 no avanço", () => {
    const moves: CncMove[] = [
      { g: "G00", x: 1000, y: 0, z: 20, tool: 1 },
      { g: "G1", x: 1000, y: 0, z: 0, f: 1200, tool: 1 },
      { g: "G1", x: 1000, y: 6000, z: 0, f: 6000, tool: 1 },
    ];
    const e = estimateMachining(moves, [{ number: 1, description: "", diameter: 6, spindle: 18000, feed: 6000, plungeFeed: 1200, passDepth: 0 }], 20000);
    // rápido ≈ hypot(1000,20)/20000*60 ≈ 3 s; mergulho 20/1200*60 = 1 s; corte 6000/6000*60 = 60 s
    expect(e.rapidSeconds).toBeCloseTo(3, 0);
    expect(e.cutSeconds).toBeCloseTo(61, 0);
    expect(formatDuration(e.seconds)).toBe("1 min 04 s");
  });
});
