/** Identifica a função apenas quando explicitamente presente na descrição da peça.
 * Evita adivinhar com base em medidas, material ou posição 3D.
 */
export function functionalPartName(description: string | null | undefined, name: string | null | undefined): string | null {
  const text = [description, name].filter(Boolean).join(" ").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const kinds: Array<[RegExp, string]> = [
    [/\b(prateleiras?|pratel\.)\b/, "Prateleira"],
    [/\b(laterais|lateral)\b/, "Lateral"],
    [/\b(fundos?|costas)\b/, "Fundo"],
    [/\b(portas?)\b/, "Porta"],
  ];
  for (const [rule,label] of kinds) if (rule.test(text)) return label;
  return null;
}
