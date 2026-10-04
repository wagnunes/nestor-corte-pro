/**
 * Dados de demonstração conforme especificação (seção 62).
 * Também expostos como CSV/JSON reais para testar o parser.
 */
import type { CNCOperation, Piece, Project, Tool } from "./types";
import { gapForThickness } from "./import-sheet";

export const DEFAULT_TOOLS: Tool[] = [
  { id: "t1", name: "FRESA_6", diameter: 6, type: "FRESA", length: 60, radius: 3, application: "Corte / rasgo" },
  { id: "t2", name: "FRESA_3", diameter: 3, type: "FRESA", length: 40, radius: 1.5, application: "Rasgo fino" },
  { id: "t3", name: "BROCA_8", diameter: 8, type: "BROCA", length: 70, radius: 4, application: "Furo cavilha" },
  { id: "t4", name: "BROCA_5", diameter: 5, type: "BROCA", length: 60, radius: 2.5, application: "Furo minifix" },
  { id: "t5", name: "V_BIT_90", diameter: 12, type: "V-BIT", length: 50, radius: 6, application: "Marcação" },
];

export function defaultProject(): Project {
  return {
    id: "prj_demo",
    name: "PROJETO DEMONSTRAÇÃO 001",
    client: "Marcenaria Modelo",
    projectRef: "DEMO-001",
    responsible: "Engenharia CNC",
    date: new Date().toISOString().slice(0, 10),
    notes: "Projeto de demonstração para validar geometria, nesting, DXF e auditoria.",
    version: 1,
    settings: {
      sheet: { width: 1840, height: 2740, margin: 15, gap: gapForThickness(18), material: "MDF", thickness: 18 },
      unit: "mm",
      origin: "bottom-left",
      scale: "1:1",
      precision: 2,
      allowRotation: true,
      grainMandatory: false,
      dogbone: "OFF",
      defaultToolDiameter: 6,
    },
  };
}

export const DEMO_CSV = `Codigo;Nome;Comprimento;Largura;Qtd;Material;Espessura;Veio;Fita_Top;Fita_Bottom;Fita_Left;Fita_Right
P001;Lateral esquerda;1200;600;2;MDF Branco;18;horizontal;1;0;1;0
P002;Prateleira;800;450;4;MDF Branco;18;horizontal;1;0;0;0
P003;Fundo;600;300;2;MDF Cru;15;vertical;0;0;0;0
P004;Porta;900;400;2;MDF Branco;18;vertical;1;1;1;1
`;

export const DEMO_JSON = JSON.stringify(
  {
    project: "DEMO-001",
    unit: "mm",
    sheet: { width: 1840, height: 2740 },
    pieces: [
      {
        code: "P001",
        name: "Lateral esquerda",
        material: "MDF Branco",
        thickness: 18,
        width: 1200,
        height: 600,
        quantity: 2,
        veio: "horizontal",
        face: "TOP",
        edgeBanding: { top: true, bottom: false, left: true, right: false },
        holes: [
          { x: 50, y: 50, diameter: 8, depth: 18, type: "THROUGH_HOLE", tool: "BROCA_8", face: "TOP" },
          { x: 1150, y: 50, diameter: 8, depth: 18, type: "THROUGH_HOLE", tool: "BROCA_8", face: "TOP" },
          { x: 50, y: 550, diameter: 8, depth: 18, type: "THROUGH_HOLE", tool: "BROCA_8", face: "TOP" },
          { x: 1150, y: 550, diameter: 8, depth: 18, type: "THROUGH_HOLE", tool: "BROCA_8", face: "TOP" },
        ],
        slots: [{ x: 300, y: 297, width: 500, height: 6, depth: 9, type: "SLOT", tool: "FRESA_6", face: "TOP" }],
        pockets: [{ x: 900, y: 200, width: 200, height: 150, depth: 6, type: "POCKET", tool: "FRESA_6", face: "TOP" }],
      },
      {
        code: "P002",
        name: "Prateleira",
        material: "MDF Branco",
        thickness: 18,
        width: 800,
        height: 450,
        quantity: 4,
        veio: "horizontal",
        face: "TOP",
        holes: [
          { x: 32, y: 50, diameter: 5, depth: 12, type: "BLIND_HOLE", tool: "BROCA_5", face: "TOP" },
          { x: 32, y: 400, diameter: 5, depth: 12, type: "BLIND_HOLE", tool: "BROCA_5", face: "TOP" },
          { x: 400, y: 50, diameter: 5, depth: 12, type: "BLIND_HOLE", tool: "BROCA_5", face: "TOP" },
          { x: 400, y: 400, diameter: 5, depth: 12, type: "BLIND_HOLE", tool: "BROCA_5", face: "TOP" },
          { x: 768, y: 50, diameter: 5, depth: 12, type: "BLIND_HOLE", tool: "BROCA_5", face: "TOP" },
          { x: 768, y: 400, diameter: 5, depth: 12, type: "BLIND_HOLE", tool: "BROCA_5", face: "TOP" },
        ],
      },
      {
        code: "P003",
        name: "Fundo",
        material: "MDF Cru",
        thickness: 15,
        width: 600,
        height: 300,
        quantity: 2,
        veio: "vertical",
        face: "TOP",
        recortes: [{ x: 300, y: 150, diameter: 80, depth: 15, type: "INNER_CUT", tool: "FRESA_6", face: "TOP" }],
      },
      {
        code: "P004",
        name: "Porta",
        material: "MDF Branco",
        thickness: 18,
        width: 900,
        height: 400,
        quantity: 2,
        veio: "vertical",
        face: "TOP",
        edgeBanding: { top: true, bottom: true, left: true, right: true },
        slots: [
          { x: 100, y: 100, width: 300, height: 8, depth: 9, type: "SLOT", tool: "FRESA_6", face: "TOP" },
          { x: 100, y: 280, width: 300, height: 8, depth: 9, type: "SLOT", tool: "FRESA_6", face: "TOP" },
        ],
        marks: [
          { x: 500, y: 100, width: 40, height: 0, type: "MARK", face: "TOP" },
          { x: 600, y: 100, width: 40, height: 0, type: "MARK", face: "TOP" },
          { x: 700, y: 100, width: 40, height: 0, type: "MARK", face: "TOP" },
          { x: 800, y: 100, width: 40, height: 0, type: "MARK", face: "TOP" },
        ],
      },
    ],
  },
  null,
  2,
);

export function pieceOperationCount(pieces: Piece[]): number {
  return pieces.reduce((a: number, p: Piece) => a + p.operations.length, 0);
}

export function operationsOf(pieces: Piece[]): CNCOperation[] {
  return pieces.flatMap((p) => p.operations);
}
