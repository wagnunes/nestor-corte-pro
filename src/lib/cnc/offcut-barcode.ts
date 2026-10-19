/**
 * Contrato entre a etiqueta SOBRA e o cadastro de estoque.
 * O leitor de código de barras USB funciona como teclado: Enter finaliza a leitura.
 *
 * A etiqueta é gravada com texto ASCII (Code 128-B). Nomes com acento na
 * descrição original não podem ser passados diretamente ao encoder antigo,
 * pois esse encoder substitui caracteres fora de ASCII por espaço.
 */
export interface OffcutBarcodeData {
  width: number;
  height: number;
  thickness: number;
  material: string;
}

export interface ParsedOffcutBarcode extends OffcutBarcodeData {
  scannedMaterial: string;
  /** Material encontrado por equivalência exata entre os nomes conhecidos. */
  recognizedMaterial: boolean;
  /** Exige conferência/correção manual quando o leitor devolve texto corrompido. */
  materialNeedsReview: boolean;
}

const compactWhitespace = (s: string) => s.replace(/\s+/g, " ").trim();
const stripThickness = (name: string, thickness: number) =>
  compactWhitespace(name).replace(/\s+(\d+(?:[.,]\d+)?)\s*mm\s*$/i, (match, n: string) =>
    Math.abs(Number(n.replace(",", ".")) - thickness) < 0.001 ? "" : match).trim();

const normalized = (text: string) =>
  compactWhitespace(text)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleUpperCase("pt-BR")
    .replace(/[^A-Z0-9]/g, "");

/** Remove acentos para o Code 128-B; não altera o nome armazenado no estoque. */
export function encodeOffcutBarcode(data: OffcutBarcodeData): string {
  const number = (n: number): string => {
    if (!Number.isFinite(n) || n <= 0 || n > 10000) throw new Error("Medida inválida para etiqueta.");
    return String(n);
  };
  const mat = stripThickness(data.material, data.thickness)
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ").trim().toUpperCase();
  if (!mat) throw new Error("Material da sobra ausente.");
  return `${number(data.width)}-${number(data.height)}-${number(data.thickness)}-${mat}`;
}

/**
 * Aceita "-" original e "=" produzido por leitores com layout de teclado
 * diferente. NÃO tenta adivinhar nomes de materiais danificados (p.ex. "~").
 * Material semelhante apenas por heurística nunca é salvo automaticamente.
 */
export function parseOffcutBarcode(
  scanned: string,
  knownMaterials: readonly string[] = [],
): ParsedOffcutBarcode | null {
  const match = /^\s*(\d{1,5}(?:[.,]\d{1,2})?)\s*[-=]\s*(\d{1,5}(?:[.,]\d{1,2})?)\s*[-=]\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*[-=]\s*(.*?)\s*$/.exec(scanned.replace(/[\r\n\t]+/g, " ").trim());
  if (!match) return null;
  const [width, height, thickness] = match.slice(1, 4).map((n) => Number(n.replace(",", ".")));
  if (!width || !height || !thickness || !Number.isFinite(width) ||
      !Number.isFinite(height) || !Number.isFinite(thickness) ||
      width > 10000 || height > 10000 || thickness > 200) return null;
  const scannedMaterial = compactWhitespace(match[4] ?? "");
  // ~ e outros caracteres incomuns revelam erro de layout/encoding: recusar
  // o texto danificado em vez de criar um material novo de nome incorreto.
  const corrupted = /[~\uFFFD\u0000-\u001F]/.test(scannedMaterial);
  const stripped = stripThickness(scannedMaterial, thickness);
  const matches = [...new Set(knownMaterials.map((x) => x.trim()).filter(Boolean))].filter((item) =>
    normalized(stripThickness(item, thickness)) === normalized(stripped) && !!normalized(stripped));
  const material = !corrupted && matches.length === 1 ? matches[0]!
    : !corrupted && /^[\p{L}\p{N} ._\-/()]+$/u.test(stripped) ? stripped : "";
  return {
    width, height, thickness, scannedMaterial, material,
    recognizedMaterial: !!material && matches.length === 1 && !corrupted,
    materialNeedsReview: corrupted || !material || matches.length !== 1,
  };
}
