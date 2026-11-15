/**
 * Leitura DOCUMENTAL dos comandos G81 Felder / F4Integrate.
 * Exemplos originais mostram D5;0 antes ou DEPOIS de X/Y/Z, inclusive
 * expressões paramétricas e G91. Não avaliar parâmetros, não inferir
 * passante, compensações Z0/LL nem movimento relativo.
 */
export interface F4gG81Fields {
  diameterMm: number;
  modifier: number;
  xMm: number | null;
  yMm: number | null;
  xExpression: string;
  yExpression: string;
  zExpression: string;
  relativeCoordinates: boolean;
  /** Resultado aritmético do literal, NÃO profundidade física. */
  algebraicZ: number | null;
  /** Somente ;0, G90/sem G91, X/Y simples e Z negativo simples. */
  simpleBlindZ: boolean;
}

const numeric = "[+-]?\\d+(?:\\.\\d+)?";
const numberRe = new RegExp(`^${numeric}$`);
const arithmeticRe = new RegExp(`^${numeric}(?:[+-]\\d+(?:\\.\\d+)?)*$`);

export function parseF4gG81Line(line: string): F4gG81Fields | null {
  // Comentários inline não participam da avaliação nem reativam comandos.
  const source = line.replace(/(\\d),(\\d)/g, "$1.$2").split(/\\/\\/|#/)[0]!.trim();
  if (source.startsWith("//") || !/G81(?=[DXYZ])/i.test(source)) return null;
  const g81Index=source.search(/G81(?=[DXYZ])/i);
  if (g81Index<0) return null;
  const prefix=source.slice(0,g81Index);
  const core=source.slice(g81Index+3);
  const relativeCoordinates=/G91(?!\\d)/i.test(prefix) && !/G90(?!\\d)/i.test(prefix.slice(prefix.lastIndexOf("G91")+3));
  const tokens=new Map<string,{value:string;modifier:string|undefined}>();
  const token=/([DXYZ])(\\([^()]*\\)|[+-]?\\d+(?:\\.\\d+)?(?:[+-]\\d+(?:\\.\\d+)?)*)?(?:;(\\d+))?/gi;
  for(const match of core.matchAll(token)){
    const key=match[1]!.toUpperCase();
    if(tokens.has(key)||!match[2])return null; // Sem adivinhar tokens duplicados/incompletos.
    tokens.set(key,{value:match[2]!,modifier:match[3]});
  }
  if(["D","X","Y","Z"].some(k=>!tokens.has(k))) return null;
  const d=tokens.get("D")!,x=tokens.get("X")!,y=tokens.get("Y")!,z=tokens.get("Z")!;
  if(!numberRe.test(d.value)||d.modifier===undefined||!/^\\d+$/.test(d.modifier))return null;
  const diameterMm=Number(d.value),modifier=Number(d.modifier);
  if(!Number.isFinite(diameterMm)||diameterMm<=0||!Number.isSafeInteger(modifier))return null;
  const xMm=numberRe.test(x.value)?Number(x.value):null;
  const yMm=numberRe.test(y.value)?Number(y.value):null;
  if((xMm!==null&&!Number.isFinite(xMm))||(yMm!==null&&!Number.isFinite(yMm)))return null;
  let algebraicZ:number|null=null;
  if(arithmeticRe.test(z.value)){
    const terms=z.value.match(/[+-]?\\d+(?:\\.\\d+)?/g)?.map(Number)??[];
    const sum=terms.reduce((a,b)=>a+b,0);
    if(terms.length&&Number.isFinite(sum))algebraicZ=sum;
  }
  const simpleBlindZ=modifier===0 && !relativeCoordinates &&
    xMm!==null && yMm!==null && numberRe.test(z.value) &&
    z.value.startsWith("-") && algebraicZ!==null && algebraicZ<0;
  return {diameterMm,modifier,xMm,yMm,xExpression:x.value,yExpression:y.value,
    zExpression:z.value,relativeCoordinates,algebraicZ,simpleBlindZ};
}
