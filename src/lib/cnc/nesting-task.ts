import { compareNestingPlans, runNesting } from "./nesting";
import { validateNestingClearances } from "./nesting-validation";
import type { Offcut } from "./offcuts";
import type { NestingResult, Piece, ProjectSettings } from "./types";

export interface NestingRequest {
  pieces: Piece[];
  settings: ProjectSettings;
  offcuts: Offcut[];
}

export type NestingWorkerMessage =
  | { type: "progress"; stage: string; percent: number }
  | { type: "checkpoint"; result: NestingResult }
  | { type: "done"; result: NestingResult }
  | { type: "error"; message: string };

export const KEEP_BEST_NESTING = "keep-best-nesting";

export function calculateNestingTask(request: NestingRequest, send: (message: NestingWorkerMessage) => void) {
  const { pieces, settings, offcuts } = request;
  const advanced = settings.nestingQuality !== "fast";
  let reported = -1;
  const report = (stage: string, percent: number) => {
    if (percent <= reported) return;
    reported = percent;
    send({ type: "progress", stage, percent });
  };
  const first = runNesting(pieces, settings, (pct) =>
    report("Montando o plano inicial", Math.min(advanced ? 30 : 95, Math.floor(pct * (advanced ? 0.30 : 0.95)))),
    offcuts, { advanced: false });
  if (!advanced) {
    send({ type: "done", result: first });
    return;
  }
  const valid = (layout: NestingResult) => !validateNestingClearances(layout, settings.sheet, pieces, settings).issues.length;
  const firstValid = valid(first);
  if (firstValid && !first.unplaced.length) send({ type: "checkpoint", result: first });
  report("Otimizando a distribuição", 31);
  const improved = runNesting(pieces, settings, (pct) =>
    report("Otimizando a distribuição", Math.min(95, 31 + Math.floor(pct * 0.64))),
    offcuts, { advanced: true, timeLimitMs: 6000 });
  report("Conferindo margens e folgas", 97);
  const worse = !valid(improved) || compareNestingPlans(improved, first, pieces, settings) > 0;
  send({ type: "done", result: firstValid && worse ? first : improved });
}
