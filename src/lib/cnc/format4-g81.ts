/**
 * Leitura DOCUMENTAL de G81 do Gabster/F4Integrate.
 *
 * As amostras incluem ;0 Z-13, ;1 Z+5, ;1 Z5 e ;1 Z-15.5+5.5.
 * Não há prova de que ;1, Z positivo ou Z composto representem uma
 * profundidade física. Nunca transformar essas variantes automaticamente
 * numa furação cega nem gerar outro comando a partir delas.
 */
export interface F4gG81Fields {
  diameterMm: number;
  modifier: number;
  xMm: number;
  yMm: number;
  zExpression: string;
  /** Resultado aritmético do literal, NÃO profundidade da ferramenta. */
  algebraicZ: number | null;
  /** Somente ;0 com Z negativo numérico simples é candidato à leitura de profundidade. */
  simpleBlindZ: boolean;
}

const numeric = "[+-]?\\d+(?:\\.\\d+)?";
const numberRe = new RegExp(`^\\s*(${numeric})\\s*$`);
const arithmeticRe = new RegExp(`^${numeric}(?:[+-]\\d+(?:\\.\\d+)?)*$`);

export function parseF4gG81Line(line: string): F4gG81Fields | null {
  const source = line.replace(/(\\d),(\\d)/g, "$1.$2").trim();
  const core = source.match(/G81D([0-9]+(?:\\.[0-9]+)?);(\\d+)X([+-]?\\d+(?:\\.\\d+)?)Y([+-]?\\d+(?:\\.\\d+)?)/i);
  const z = source.match(/Z(\\([^)]*\\)|[+-]?\\d+(?:\\.\\d+)?(?:[+-]\\d+(?:\\.\\d+)?)*)/i);
  if (!core || !z) return null;
  const diameterMm = Number(core[1]), modifier = Number(core[2]);
  const xMm = Number(core[3]), yMm = Number(core[4]);
  if (![diameterMm,modifier,xMm,yMm].every(Number.isFinite) || diameterMm <= 0 || !Number.isInteger(modifier)) return null;
  const zExpression = z[1]!;
  let algebraicZ: number | null = null;
  if (arithmeticRe.test(zExpression)) {
    const values = zExpression.match(/[+-]?\\d+(?:\\.\\d+)?/g)?.map(Number) ?? [];
    const sum = values.reduce((a,b)=>a+b,0);
    if (values.length && Number.isFinite(sum)) algebraicZ=sum;
  }
  return {
    diameterMm, modifier, xMm, yMm, zExpression, algebraicZ,
    simpleBlindZ: modifier===0 && !!numberRe.exec(zExpression) &&
      zExpression.startsWith("-") && algebraicZ!==null && algebraicZ<0,
  };
}
