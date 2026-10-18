/**
 * Dados geométricos anonimizados de um lote real de marcenaria:
 * 244 instâncias, 7 grupos de chapa, 4 painéis em L.
 * Sem nomes, códigos originais, clientes, módulos, etiquetas ou ferramentas.
 * Peças equivalentes foram agrupadas em quantidades (68 tipos); isso preserva
 * a demanda dimensional, mas NÃO a ordem de importação original.
 *
 * Colunas: [grupo, largura original, altura original, tipo de contorno, quantidade]
 * Grupo: [espessura, temVeio]. Madeira com veio é normalizada para Y na importação.
 */
import type { Piece } from "../types";

const groups: [number, boolean][] = [
  [25, false], [25, true], [6, true], [15, false],
  [18, false], [15, true], [15, false],
];
const cutlist = `0,120,520,0,1;0,662.5,558,0,2;0,978,538,0,1;0,1344,558,0,1;0,1349,558,0,2;0,1349,580,0,1;0,1500,1143,1,1;0,1530,1570,2,2;0,1849,580,0,1;0,2429,558,0,1;0,2480,580,0,2;1,1349,580,0,1;1,1530,1570,2,1;1,1849,580,0,1;1,2480,580,0,2;1,2655,70,0,3;2,628,448,0,2;2,633.5,498,0,12;2,636.5,498,0,10;2,2451,503.5,0,1;2,2451,1367.5,0,1;2,2451,1371,0,1;2,2457,477,0,1;3,89,485,0,1;3,120,500,0,2;3,411,100,0,3;3,443,100,0,2;3,450,65,0,4;3,463,70,0,1;3,475,75,0,2;3,480,70,0,1;3,480,75,0,1;3,500,55,0,20;3,500,99,0,24;3,610,1387.5,0,1;3,614,41,0,4;3,619.5,75,0,24;3,622.5,31,0,20;3,1329,70,0,2;3,1329,104.5,0,1;3,1329,500,0,1;3,1344,70,0,1;3,1349,70,0,1;3,1470.5,70,0,2;3,2456,70,0,1;4,70,661.5,0,10;4,115,675.5,0,2;4,159,658.5,0,12;4,461.5,100,0,2;4,463,468,0,5;4,463,500,0,2;4,480,100,0,1;4,480,540,0,1;4,640,480,0,1;4,662.5,548,0,4;4,978,558,0,1;4,1735,100,0,2;4,2004,558,0,1;4,2390,100,0,1;4,2476,497,0,1;4,2480,500,0,2;5,420,1500,0,1;5,420,1573,0,1;5,2005,1573,0,1;5,2015,1500,0,1;6,481,100,0,16;6,1735,100,0,4;6,2390,100,0,2`;
const lContour1 = [
  { x: 0, y: 0 }, { x: 0, y: 540 }, { x: 960, y: 540 },
  { x: 960, y: 1143 }, { x: 1500, y: 1143 }, { x: 1500, y: 0 },
];
const lContour2 = [
  { x: 0, y: 0 }, { x: 0, y: 570 }, { x: 960, y: 570 },
  { x: 960, y: 1570 }, { x: 1530, y: 1570 }, { x: 1530, y: 0 },
];
export function anonymizedRealCutlist(): Piece[] {
  return cutlist.split(";").map((record, i) => {
    const [group = 0, rawW = 0, rawH = 0, contourType = 0, quantity = 1] = record.split(",").map(Number);
    const [thickness, locked] = groups[group]!;
    const originalContour = contourType === 1 ? lContour1 : contourType === 2 ? lContour2 : null;
    const contour = !originalContour ? null : locked
      ? originalContour.map((p) => ({ x: rawH - p.y, y: p.x }))
      : originalContour;
    return {
      id: `anon-${i}`, code: `P${i + 1}`, name: `Parte ${i + 1}`,
      material: `GRUPO_${group}`, thickness,
      width: locked ? rawH : rawW, height: locked ? rawW : rawH,
      quantity, grainDirection: locked ? "vertical" : "none",
      rotationLocked: locked,
      edgeBanding: { top: false, bottom: false, left: false, right: false },
      operations: [], face: "TOP", contour,
      origin: { file: "dados geometricos anonimos", line: null, jsonPath: null },
    };
  });
}

/** Reconstitui a ordem de importação original sem qualquer identificador do cliente. */
const arrivalOrder = `5,11,14,10,10,14,8,13,3,9,19,30,20,41,4,4,21,42,55,37,37,18,32,32,37,37,18,32,32,37,37,18,32,32,37,37,18,32,32,37,37,18,32,32,37,37,18,32,32,37,37,18,32,32,37,37,18,32,32,37,37,18,32,32,37,37,18,32,32,6,7,12,63,64,61,62,7,2,57,54,54,54,54,36,36,17,33,33,36,36,17,33,33,36,36,17,33,33,36,36,17,33,33,36,36,17,33,33,36,36,17,33,33,36,36,17,33,33,36,36,17,33,33,36,36,17,33,33,36,36,17,33,33,36,36,17,33,33,45,45,45,45,45,45,45,45,45,45,47,47,47,47,47,47,47,47,47,47,47,47,47,52,1,1,44,43,43,15,15,22,28,24,24,38,38,40,39,53,23,50,50,60,60,46,46,49,49,49,49,49,59,35,35,16,27,27,35,35,16,27,27,0,25,26,26,25,25,51,48,48,15,31,29,29,34,65,65,65,67,67,65,65,58,65,65,65,65,66,66,65,65,56,65,65,65,66,66,65,65,56`;
export function anonymizedOriginalOrderCutlist(): Piece[] {
  const classes = anonymizedRealCutlist();
  const indexes = arrivalOrder.split(",").map(Number);
  if (indexes.length !== 244 || indexes.some((i) => !classes[i])) throw new Error("Ordem do lote anonimo incompleta");
  return indexes.map((idx, i) => ({
    ...classes[idx]!,
    id: `anon-instance-${i}`, code: `P${i + 1}`,
    name: `Parte ${i + 1}`, quantity: 1,
  }));
}
