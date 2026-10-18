/**
 * Comparação justa entre a branch base e o motor experimental.
 * A CI materializa src/lib/cnc/nesting-baseline-ci.ts do SHA da base do PR.
 * Não gera TAP, não modifica dados/chapas e não publica resultados de produção.
 */
import fixture from "../src/lib/cnc/__fixtures__/smart-gourmet.rhex.json";
import { defaultProject } from "../src/lib/cnc/demo";
import { applyImportedSheet } from "../src/lib/cnc/import-sheet";
import { parseRhex } from "../src/lib/cnc/rhex";
import { anonymizedRealCutlist, anonymizedOriginalOrderCutlist } from "../src/lib/cnc/__fixtures__/nesting-real-anonymized";
import { validateNestingClearances } from "../src/lib/cnc/nesting-validation";
import { actualArea } from "../src/lib/cnc/nesting-shapes";
import { detectOffcuts } from "../src/lib/cnc/offcuts";
import type { NestingResult, Piece, ProjectSettings } from "../src/lib/cnc/types";
import type { Offcut } from "../src/lib/cnc/offcuts";

type NestingEngine = (pieces: Piece[], settings: ProjectSettings,
  onProgress?: (pct: number) => void, offcuts?: Offcut[],
  options?: { advanced?: boolean; timeLimitMs?: number }) => NestingResult;
const base = (await import("../src/lib/cnc/nesting-baseline-ci.ts")) as { runNesting: NestingEngine };
const experimental = (await import("../src/lib/cnc/nesting.ts")) as { runNesting: NestingEngine };

const emptyBands = { top: false, bottom: false, left: false, right: false };
function rect(id: string, width: number, height: number, extra: Partial<Piece> = {}): Piece {
  return {
    id, code: id, name: id, material: "MDF", thickness: 18, width, height,
    quantity: 1, grainDirection: "none", rotationLocked: false, edgeBanding: emptyBands,
    operations: [], face: "TOP", origin: { file: "benchmark", line: null, jsonPath: null },
    ...extra,
  };
}
function settings(width = 1840, height = 2740, gap = 7): ProjectSettings {
  const initial = defaultProject().settings;
  return {
    ...initial, sheet: { ...initial.sheet, width, height, gap, material: "MDF",
      thickness: 18, margin: 15 },
    nestingQuality: "fast",
  };
}
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => { s = (1664525 * s + 1013904223) >>> 0; return s / 4294967296; };
}
function rectangles(amount: number, seed: number) {
  const random = seeded(seed);
  const ws = [270, 315, 400, 460, 520, 590, 700, 840, 1070, 1200];
  const hs = [130, 200, 260, 330, 450, 550, 620, 750, 960, 1200];
  return Array.from({ length: amount }, (_, i) =>
    rect(`R${i}`, ws[Math.floor(random() * ws.length)]!,
      hs[Math.floor(random() * hs.length)]!, {
      grainDirection: random() < 0.50 ? "vertical" : "none",
      rotationLocked: random() < 0.15,
    }));
}
function corner(id: string, width: number, height: number, leg: number): Piece {
  return rect(id, width, height, {
    contour: [
      { x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: leg },
      { x: leg, y: leg }, { x: leg, y: height }, { x: 0, y: height },
    ],
  });
}
interface Scenario {
  name: string;
  pieces: Piece[];
  settings: ProjectSettings;
  offcuts?: Offcut[];
  advanced?: boolean;
}
const imported = parseRhex(fixture, "benchmark-smart-gourmet.rhex");
const scenarios: Scenario[] = [
  {
    name: "LOTE REAL ORDEM ORIGINAL — 244 pecas, rapido",
    pieces: anonymizedOriginalOrderCutlist(), settings: settings(1840, 2740),
  },
  {
    name: "LOTE REAL ORDEM ORIGINAL — 244 pecas, avancado",
    pieces: anonymizedOriginalOrderCutlist(), settings: { ...settings(1840, 2740), nestingQuality: "advanced" },
    advanced: true,
  },
  {
    name: "LOTE ANONIMIZADO REAL — 244 pecas, 7 grupos, rapido",
    pieces: anonymizedRealCutlist(), settings: settings(1840, 2740),
  },
  {
    name: "LOTE ANONIMIZADO REAL — 244 pecas, avancado",
    pieces: anonymizedRealCutlist(), settings: { ...settings(1840, 2740), nestingQuality: "advanced" },
    advanced: true,
  },
  {
    name: "SMART real — 56 tipos/importados, varios materiais",
    pieces: imported.pieces,
    settings: { ...applyImportedSheet(defaultProject().settings, imported.sheet, "Branco TX 15mm"),
      nestingQuality: "fast" },
  },
  { name: "Retangulares 26 com restricao de veio", pieces: rectangles(26, 1234), settings: settings() },
  { name: "Retangulares 48 com restricao de veio", pieces: rectangles(48, 4679), settings: settings() },
  {
    name: "L e pequenos no mesmo grupo",
    pieces: [
      corner("L1", 660, 620, 190), corner("L2", 660, 620, 190),
      rect("F1", 170, 170), rect("F2", 270, 200),
      rect("F3", 160, 230), rect("F4", 300, 250),
    ],
    settings: settings(1000, 1500, 12),
  },
  {
    name: "Sobras de estoque e pecas",
    pieces: rectangles(24, 909),
    settings: settings(),
    offcuts: [
      { id: "estoque-A", material: "MDF", thickness: 18, width: 1400, height: 1100 },
      { id: "estoque-B", material: "MDF", thickness: 18, width: 940, height: 1200 },
    ],
  },
  {
    name: "Retangulares 26 — modo avancado",
    pieces: rectangles(26, 1234),
    settings: { ...settings(), nestingQuality: "advanced" },
    advanced: true,
  },
];
function metrics(result: NestingResult, pieces: Piece[], s: ProjectSettings, ms: number) {
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const placed = result.sheets.flatMap((sh) => sh.items);
  const physicalArea = placed.reduce((sum, it) =>
    sum + actualArea(byId.get(it.pieceId)!, s), 0);
  const usableArea = result.sheets.reduce((sum, sh) => sum +
    Math.max(0, (sh.width - 2 * s.sheet.margin) * (sh.height - 2 * s.sheet.margin)), 0);
  const rawStockArea = result.sheets.reduce((sum, sh) => sum + sh.width * sh.height, 0);
  const issues = validateNestingClearances(result, s.sheet, pieces, s).issues;
  const offcuts = detectOffcuts(result.sheets, s.sheet);
  const last = [...result.sheets].reverse().find((sh) => !sh.offcutId);
  const layoutFingerprint = result.sheets.flatMap((sh, index) => sh.items.map((it) =>
    [index, it.instanceId, it.x.toFixed(1), it.y.toFixed(1), it.rotation].join(":"))).sort().join("|");
  return {
    sheets: result.sheets.length,
    fullSheets: result.sheets.filter((sh) => !sh.offcutId).length,
    reusedOffcuts: result.sheets.filter((sh) => !!sh.offcutId).length,
    placed: placed.length,
    unplaced: result.unplaced.length,
    realAreaPercent: usableArea > 0 ? +(100 * physicalArea / usableArea).toFixed(2) : 0,
    rawStockAreaM2: +(rawStockArea / 1e6).toFixed(3),
    lastFullSheetPieces: last?.items.length ?? 0,
    lastFullSheetUsedPercent: last ? +(100 * last.usedArea / last.usableArea).toFixed(2) : 0,
    largestReusableOffcutM2: +(Math.max(0, ...offcuts.map((o) => o.width * o.height)) / 1e6).toFixed(3),
    totalReusableOffcutsM2: +(offcuts.reduce((sum, o) => sum + o.width * o.height, 0) / 1e6).toFixed(3),
    layoutFingerprint,
    gapOrMarginViolations: issues.length,
    elapsedMs: Math.round(ms),
    perGroup: Object.fromEntries(Array.from(new Set(result.sheets.map((sh) => sh.material ?? ""))).sort().map((g) => {
      const groupSheets = result.sheets.filter((sh) => (sh.material ?? "") === g);
      return [g, { sheets: groupSheets.length, fullSheets: groupSheets.filter((sh) => !sh.offcutId).length,
        pieces: groupSheets.reduce((n, sh) => n + sh.items.length, 0),
        utilization: +(100 * groupSheets.reduce((a, sh) => a + sh.usedArea, 0) /
          Math.max(1, groupSheets.reduce((a, sh) => a + sh.usableArea, 0))).toFixed(2),
      }];
    })),
  };
}
let better = 0, same = 0, worse = 0;
console.log("\n=== BENCHMARK COMPARATIVO (BASE x EXPERIMENTAL) ===");
for (const scenario of scenarios) {
  function run(engine: NestingEngine) {
    const begin = performance.now();
    const result = engine(scenario.pieces, scenario.settings, undefined,
      scenario.offcuts ?? [], { advanced: !!scenario.advanced, timeLimitMs: 1300 });
    return metrics(result, scenario.pieces, scenario.settings, performance.now() - begin);
  }
  const previous = run(base.runNesting);
  const newResult = run(experimental.runNesting);
  const diff = newResult.fullSheets - previous.fullSheets;
  const verdict = newResult.gapOrMarginViolations || newResult.unplaced > previous.unplaced
    ? "REGRESSION/INVALID"
    : diff < 0 ? "BETTER" : diff > 0 ? "WORSE" : "SAME_SHEETS";
  if (verdict === "BETTER") better++;
  else if (verdict === "SAME_SHEETS") same++;
  else worse++;
  const layoutChanged = previous.layoutFingerprint !== newResult.layoutFingerprint;
  const { layoutFingerprint: _pLayout, ...previousMetrics } = previous;
  const { layoutFingerprint: _eLayout, ...experimentalMetrics } = newResult;
  console.log(JSON.stringify({ scenario: scenario.name, previous: previousMetrics,
    experimental: experimentalMetrics, deltaFullSheets: diff, layoutChanged, verdict }));
}
console.log(JSON.stringify({ summary: { better, same, worse, total: scenarios.length } }));

console.log("\n=== AMOSTRA EXPLORATORIA — 40 LOTES RETANGULARES DETERMINISTICOS ===");
let improved = 0, worsened = 0, equal = 0;
let lessTime = 0, moreTime = 0;
const examples: { seed: number; baseSheets: number; newSheets: number;
  baseOffcutM2: number; newOffcutM2: number; baseMs: number; newMs: number }[] = [];
for (let seed = 1; seed <= 40; seed++) {
  const parts = rectangles(16 + seed % 18, seed * 17891);
  const s = settings(1250, 1950, 7);
  s.allowRotation = seed % 3 !== 0;
  const t0 = performance.now();
  const old = base.runNesting(parts, s, undefined, [], { advanced: false });
  const t1 = performance.now();
  const next = experimental.runNesting(parts, s, undefined, [], { advanced: false });
  const t2 = performance.now();
  const oldM = metrics(old, parts, s, t1 - t0);
  const newM = metrics(next, parts, s, t2 - t1);
  const delta = newM.fullSheets - oldM.fullSheets;
  if (delta < 0) improved++; else if (delta > 0) worsened++; else equal++;
  if (newM.elapsedMs < oldM.elapsedMs) lessTime++; else if (newM.elapsedMs > oldM.elapsedMs) moreTime++;
  if (delta !== 0 || Math.abs(newM.totalReusableOffcutsM2 - oldM.totalReusableOffcutsM2) > 0.2) {
    examples.push({ seed, baseSheets: oldM.fullSheets, newSheets: newM.fullSheets,
      baseOffcutM2: oldM.totalReusableOffcutsM2,
      newOffcutM2: newM.totalReusableOffcutsM2,
      baseMs: oldM.elapsedMs, newMs: newM.elapsedMs });
  }
}
console.log(JSON.stringify({ exploration: { improved, worsened, equal,
  experimentalFaster: lessTime, experimentalSlower: moreTime, total: 40,
  notableExamples: examples.slice(0, 12) } }));
