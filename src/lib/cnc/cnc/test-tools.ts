import type { CncSettings, CncTool } from "./types";
import { DEFAULT_CNC_SETTINGS } from "./types";

/**
 * Banco de ferramentas usado apenas pelos testes automatizados.
 * O sistema em produção não embute lista padrão: o operador importa um
 * arquivo .vtdb ou cadastra as ferramentas manualmente na tela CNC.
 */
export const TEST_CNC_TOOLS: CncTool[] = [
  { number: 1, description: "BROCA 5MM 202", diameter: 5, spindle: 16000, feed: 600, plungeFeed: 600, passDepth: 0 },
  { number: 2, description: "FRESA 6MM (rasgos)", diameter: 6, spindle: 16000, feed: 3000, plungeFeed: 500, passDepth: 0 },
  { number: 8, description: "FRESA 6MM (pockets)", diameter: 6, spindle: 18000, feed: 5000, plungeFeed: 500, passDepth: 0 },
  { number: 3, description: "FRESA T3 6MM (corte)", diameter: 6, spindle: 21000, feed: 7500, plungeFeed: 500, passDepth: 0 },
  { number: 4, description: "BROCA NP 8MM", diameter: 8, spindle: 16000, feed: 600, plungeFeed: 600, passDepth: 0 },
  { number: 35, description: "BROCA CANECO 35MM", diameter: 35, spindle: 6000, feed: 400, plungeFeed: 400, passDepth: 0 },
];

export const TEST_CNC_SETTINGS: CncSettings = { ...DEFAULT_CNC_SETTINGS, tools: TEST_CNC_TOOLS };
