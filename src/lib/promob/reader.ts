import type { ExecutiveSource } from "./entities";
/** Keeps XML parsing and geometry off the UI thread; no server or production-store writes. */
export function readExecutivePromob(file: File, signal: AbortSignal): Promise<ExecutiveSource> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new DOMException("Leitura cancelada", "AbortError")); return; }
    const worker = new Worker(new URL("./reader.worker.ts", import.meta.url), { type: "module" });
    const finish = () => { worker.terminate(); signal.removeEventListener("abort", abort); };
    const abort = () => { finish(); reject(new DOMException("Leitura cancelada", "AbortError")); };
    signal.addEventListener("abort", abort, { once: true });
    worker.onmessage = (event: MessageEvent<{ source?: ExecutiveSource; error?: string }>) => {
      finish();
      if (event.data.source) resolve(event.data.source);
      else reject(new Error(event.data.error ?? "O projeto não pôde ser lido."));
    };
    worker.onerror = () => { finish(); reject(new Error("Não foi possível processar o Promob em segundo plano. Reabra o arquivo.")); };
    worker.postMessage(file);
  });
}
