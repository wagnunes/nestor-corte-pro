import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { BUILTIN_POSTS, TURBO_DUO_POST_ID } from "./builtin-posts";
import { resolvePost } from "./cnc-exporter";
import { DEFAULT_CNC_SETTINGS } from "./types";

describe("pós TURBO_DUO embutido", () => {
  it("é idêntico ao .pp de referência e resolve com coordenadas negativas", () => {
    const fixture = readFileSync(new URL("../__fixtures__/TURBO_DUO_DNA_ASPIRE.pp", import.meta.url), "utf8");
    expect(BUILTIN_POSTS[0]!.source.replace(/\r/g, "")).toBe(fixture.replace(/\r/g, ""));
    const r = resolvePost({ ...DEFAULT_CNC_SETTINGS, activePostId: TURBO_DUO_POST_ID });
    expect("error" in r).toBe(false);
    if (!("error" in r)) { expect(r.isRaizen).toBe(false); expect(r.negative).toBe(true); expect(r.post.extension).toBe("tap"); }
  });
});
