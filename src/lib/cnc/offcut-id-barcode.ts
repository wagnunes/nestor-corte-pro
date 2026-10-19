/** Código único da sobra física cadastrada no banco de dados (UUID).
 * A etiqueta gerada ANTES do cadastro não tem ID e não pode dar baixa.
 * Formato sem separadores, compatível com leitores USB e Code128-B.
 */
export function encodeStoredOffcutId(id: string): string {
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) {
    throw new Error("ID de sobra inválido.");
  }
  return "SBR1" + id.replace(/-/g, "").toUpperCase();
}
export function parseStoredOffcutId(scan: string): string | null {
  const compact = scan.trim().replace(/[\r\n\t\s]/g, "").toUpperCase();
  const m = /^SBR1([0-9A-F]{32})$/.exec(compact);
  if (!m) return null;
  const n = m[1]!;
  return `${n.slice(0,8)}-${n.slice(8,12)}-${n.slice(12,16)}-${n.slice(16,20)}-${n.slice(20)}`.toLowerCase();
}
