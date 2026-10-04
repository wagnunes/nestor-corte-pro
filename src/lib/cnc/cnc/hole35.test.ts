import { describe, it, expect } from "vitest";
import { resolveHole35Tool } from "./tool-manager";
import { DEFAULT_CNC_SETTINGS } from "./types";
import type { CncTool } from "./types";

const t = (number: number, description: string, diameter: number): CncTool =>
  ({ number, description, diameter, spindle: 18000, feed: 5000, plungeFeed: 2000, passDepth: 0 }) as CncTool;

describe("furo Ø35", () => {
  const tools = [t(3, "FRESA CORTE 6MM", 6), t(23, "BROCA 5MM", 5), t(12, "BROCA 35MM", 35)];
  it("interpolado sem T8 usa fresa Ø6", () => {
    expect(resolveHole35Tool({ ...DEFAULT_CNC_SETTINGS, tools, hole35Mode: "BORE" })?.number).toBe(3);
  });
  it("broca usa broca Ø35", () => {
    expect(resolveHole35Tool({ ...DEFAULT_CNC_SETTINGS, tools, hole35Mode: "DRILL" })?.number).toBe(12);
  });
  it("escolha manual compatível vence", () => {
    const more = [...tools, t(5, "FRESA 8MM", 8)];
    expect(resolveHole35Tool({ ...DEFAULT_CNC_SETTINGS, tools: more, hole35Mode: "BORE", hole35Tool: 5 })?.number).toBe(5);
  });
  it("sem compatível retorna null", () => {
    expect(resolveHole35Tool({ ...DEFAULT_CNC_SETTINGS, tools: [tools[1]!], hole35Mode: "DRILL" })).toBeNull();
  });
});
