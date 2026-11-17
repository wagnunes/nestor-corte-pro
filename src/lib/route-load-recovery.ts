const MISSING_CHUNK_RE = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i;
const MISSING_SPLIT_EXPORT_RE = /Cannot read properties of undefined \(reading ['"]component['"]\)/i;

// Only the lazy route loader identifies this TypeError as a broken split module.
// An ordinary component TypeError must remain visible instead of forcing a reload.
export function isRecoverableRouteLoadError(error: unknown): boolean {
  if (!(error instanceof Error)) return MISSING_CHUNK_RE.test(String(error));
  return MISSING_CHUNK_RE.test(error.message) ||
    (MISSING_SPLIT_EXPORT_RE.test(error.message) && /lazyRouteComponent/.test(error.stack ?? ""));
}

export function reloadOnceForStaleChunk(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const key = "nestor.chunkReload";
    const now = Date.now();
    const last = Number(window.sessionStorage.getItem(key) || 0);
    if (now - last < 30_000) return false;
    // Write before reloading: a persistent failure cannot trigger a reload loop.
    window.sessionStorage.setItem(key, String(now));
    window.location.reload();
    return true;
  } catch {
    // Storage can be denied in embedded/private browsers; keep the error screen usable.
    return false;
  }
}