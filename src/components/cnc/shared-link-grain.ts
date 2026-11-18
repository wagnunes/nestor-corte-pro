/**
 * Mapeamento VISUAL de veio restrito ao 3D de montagem por link compartilhado.
 *
 * O primeiro eixo de superfície local do painel Promob é a direção longitudinal
 * da peça. A rotação espacial já está embutida nos 8 vértices / frame do painel.
 * Por isso o veio deve seguir essa direção local, inclusive quando o painel é
 * instalado na horizontal ou quando sua largura supera sua altura.
 *
 * "vertical"/"horizontal" indica a orientação DO DESENHO da textura no arquivo,
 * não a orientação espacial do móvel.
 */
export function sharedLinkGrainUvSwap(grainDirection: string | undefined): boolean | null {
  if (grainDirection === "vertical") return true; // longitudinal no V da imagem
  if (grainDirection === "horizontal") return false; // longitudinal no U da imagem
  return null; // sem veio: não forçar orientação
}

/**
 * Resolve os eixos locais que abastecem U e V nas faces amplas. Não altera a
 * geometria, os pontos do painel nem o mapeamento de fitas/arestas estreitas.
 * O eixo 0 é a dimensão longitudinal nas peças Promob convencionais; se for
 * a espessura, o eixo 1 passa a ser a primeira direção da superfície.
 */
export function sharedLinkFaceGrainUvAxes(
  faceAxis: number,
  thinAxis: number,
  grainDirection: string | undefined,
): [number, number] | null {
  const swap = sharedLinkGrainUvSwap(grainDirection);
  if (swap === null || faceAxis !== thinAxis || ![0, 1, 2].includes(faceAxis)) return null;
  const faceAxes = [0, 1, 2].filter((axis) => axis !== faceAxis);
  const lengthAxis = faceAxes.includes(0) ? 0 : faceAxes[0];
  const acrossAxis = faceAxes.find((axis) => axis !== lengthAxis);
  if (lengthAxis === undefined || acrossAxis === undefined) return null;
  return swap ? [acrossAxis, lengthAxis] : [lengthAxis, acrossAxis];
}
