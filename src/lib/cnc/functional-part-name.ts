/** Função explícita no nome/descrição ou no código de origem Promob.
 * FRT (presente nas cenas reais) e FTR (alias) representam frentes.
 * Não infere função de tamanho, material nem orientação da peça.
 */
export function functionalPartName(description: string | null | undefined, name: string | null | undefined): string | null {
  const text = [description, name].filter(Boolean).join(" ")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/(?:^|[^a-z0-9])(?:frt|ftr)(?=$|[^a-z0-9])/.test(text)) return "Frente";
  const words = text.replace(/[_-]/g, " ");
  const kinds: Array<[RegExp, string]> = [
    [/\b(prateleiras?|pratel\.)\b/, "Prateleira"],
    [/\b(laterais|lateral)\b/, "Lateral"],
    [/\b(fundos?|costas)\b/, "Fundo"],
    [/\b(portas?)\b/, "Porta"],
    [/\b(frentes?)\b/, "Frente"],
  ];
  for (const [rule,label] of kinds) if (rule.test(words)) return label;
  return null;
}
