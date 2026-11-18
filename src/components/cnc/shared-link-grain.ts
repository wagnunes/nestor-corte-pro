/**
 * Resolução visual do veio APENAS para montagem 3D por link compartilhado.
 * O mundo Promob usa Z como altura. A orientação vertical de uma textura
 * deve acompanhar a altura do móvel, nunca o maior lado do painel.
 * Retorna o índice do vetor que deve alimentar V (0 ou 1), ou null se a
 * face não for vertical/confiável; nesse caso o viewer preserva o UV atual.
 */
export function sharedLinkVerticalUvAxis(
  first: readonly number[],
  second: readonly number[],
  grainDirection: string | undefined,
): 0 | 1 | null {
  if (grainDirection !== "vertical") return null;
  const verticalAlignment = (v: readonly number[]): number => {
    if (v.length !== 3 || !v.every(Number.isFinite)) return 0;
    const length = Math.hypot(v[0], v[1], v[2]);
    return length > 1e-6 ? Math.abs(v[2]) / length : 0;
  };
  const a = verticalAlignment(first), b = verticalAlignment(second);
  // Nunca inventar um eixo vertical em tampos, bases ou painéis inclinados.
  if (Math.max(a, b) < 0.75 || Math.abs(a - b) < 0.2) return null;
  return a > b ? 0 : 1;
}
