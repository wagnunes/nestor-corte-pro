/**
 * RaizenPostProcessor: blocos do pós "RAIZEN SOLID TAF" (.pp).
 * [N] = número da linha (cada linha do arquivo conta, como no TAP de referência).
 * Formatos: X/Y/Z/I/J 3 casas, F 1 casa, S inteiro, ponto decimal, CRLF.
 */
export interface PostProcessor {
  name: string;
  extension: string;
  lineEnding: string;
  header(tool: number, spindle: number, author: string): string[];
  toolChange(tool: number, spindle: number): string[];
  segment(name: string): string[];
  rapid(x: number, y: number, z: number | null): string;
  feed(x: number, y: number, z: number, f?: number): string;
  arc(cw: boolean, x: number, y: number, i: number, j: number, f?: number): string;
  footer(): string[];
  endMark: string;
  /** Pós importados que não definem comentários não recebem linha extra de ponto zero. */
  emitOriginComment?: boolean;
  /** Contexto extra (nome do arquivo, ferramentas, limites) para pós importados. */
  setContext?(ctx: unknown): void;
}

export function fmt3(v: number): string {
  const s = (Math.round(v * 1000) / 1000).toFixed(3);
  return s === "-0.000" ? "0.000" : s;
}
export const fmtF = (v: number) => v.toFixed(1);
export const fmtS = (v: number) => String(Math.round(v));

export const RaizenPostProcessor: PostProcessor = {
  name: "RAIZEN SOLID TAF",
  extension: "tap",
  lineEnding: "\r\n",
  header: (t, s, author) => [
    `(RAIZEN - Solid V1.01 - by ${author})`,
    "(######## Troca de ferramentas ########)",
    `(   NUMERO DA FERRAMENTA:${t})`,
    " ",
    "[N] M157",
    "[N] M158",
    "[N] M162",
    `[N] T${t} M6`,
    `[N] M3 S${fmtS(s)}`,
    "[N] M150",
  ],
  toolChange: (t, s) => [
    "[N] M5",
    " ",
    "(######## Troca de ferramentas ########)",
    `(   NUMERO DA FERRAMENTA:${t})`,
    " ",
    `[N] T${t} M6`,
    `[N] M3 S${fmtS(s)}`,
  ],
  segment: (name) => [`(${name.replace(/[()]/g, "")})`, "()"],
  rapid: (x, y, z) => `[N]G00X${fmt3(x)}Y${fmt3(y)}${z === null ? "" : `Z${fmt3(z)}`}`,
  feed: (x, y, z, f) => `[N]G1X${fmt3(x)}Y${fmt3(y)}Z${fmt3(z)}${f === undefined ? "" : `F${fmtF(f)}`}`,
  arc: (cw, x, y, i, j, f) =>
    `[N]${cw ? "G2" : "G3"}X${fmt3(x)}Y${fmt3(y)}I${fmt3(i)}J${fmt3(j)}${f === undefined ? "" : `F${fmtF(f)}`}`,
  footer: () => ["[N] M5", "[N] M159", "[N] M163", "[N] M151", "[N] G53 Z-5", "[N] G53 X30 Y2800", "[N] M30"],
  endMark: "%",
};
