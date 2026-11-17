import { afterEach, describe, expect, it, vi } from "vitest";
import { isRecoverableRouteLoadError, reloadOnceForStaleChunk } from "./route-load-recovery";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("route load recovery", () => {
  it("recognizes the reported missing component in the split route loader", () => {
    const error = new TypeError("Cannot read properties of undefined (reading 'component')");
    error.stack = "TypeError at https://example.test/assets/lazyRouteComponent-CI0TWExI.js:1:5252";
    expect(isRecoverableRouteLoadError(error)).toBe(true);
  });

  it("does not reload for an ordinary component bug", () => {
    const error = new TypeError("Cannot read properties of undefined (reading 'component')");
    error.stack = "TypeError at AuthPage (auth.tsx:40:12)";
    expect(isRecoverableRouteLoadError(error)).toBe(false);
    expect(isRecoverableRouteLoadError(new Error("Invalid login credentials"))).toBe(false);
  });

  it("retains recovery for missing dynamic chunks", () => {
    expect(isRecoverableRouteLoadError(new TypeError("Failed to fetch dynamically imported module: /assets/auth.js"))).toBe(true);
  });

  it("reloads once and suppresses immediate retries", () => {
    const storage = new Map<string, string>();
    const reload = vi.fn();
    vi.stubGlobal("window", {
      sessionStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) },
      location: { reload },
    });
    vi.spyOn(Date, "now").mockReturnValue(100_000);
    expect(reloadOnceForStaleChunk()).toBe(true);
    expect(reloadOnceForStaleChunk()).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does not throw or reload when storage is unavailable", () => {
    const reload = vi.fn();
    vi.stubGlobal("window", { sessionStorage: { getItem: () => { throw new Error("SecurityError"); } }, location: { reload } });
    expect(reloadOnceForStaleChunk()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});