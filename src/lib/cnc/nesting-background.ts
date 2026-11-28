import {
  calculateNestingTask, KEEP_BEST_NESTING, type NestingRequest, type NestingWorkerMessage,
} from "./nesting-task";
import type { NestingResult } from "./types";

export function nestInBackground(
  request: NestingRequest,
  progress?: (stage: string, percent: number) => void,
  signal?: AbortSignal,
): Promise<NestingResult> {
  return new Promise((resolve, reject) => {
    let checkpoint: NestingResult | undefined;
    let worker: Worker | undefined;
    const cleanup = () => {
      worker?.terminate();
      signal?.removeEventListener("abort", abort);
    };
    const abort = () => {
      cleanup();
      if (checkpoint && signal?.reason === KEEP_BEST_NESTING) resolve(checkpoint);
      else reject(new DOMException("Busca de nesting cancelada.", "AbortError"));
    };
    const receive = (message: NestingWorkerMessage) => {
      if (message.type === "progress") progress?.(message.stage, message.percent);
      else if (message.type === "checkpoint") checkpoint = message.result;
      else {
        cleanup();
        if (message.type === "done") resolve(message.result);
        else reject(new Error(message.message));
      }
    };
    if (signal?.aborted) { abort(); return; }
    signal?.addEventListener("abort", abort, { once: true });
    try {
      if (typeof Worker === "undefined") {
        calculateNestingTask(request, receive);
        return;
      }
      worker = new Worker(new URL("./nesting-worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = ({ data }: MessageEvent<NestingWorkerMessage>) => receive(data);
      worker.onerror = () => {
        cleanup();
        if (checkpoint) resolve(checkpoint);
        else reject(new Error("Falha ao executar o nesting em segundo plano."));
      };
      worker.postMessage(request);
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}
