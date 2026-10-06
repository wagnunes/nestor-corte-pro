/** Payload Pix "copia e cola" (BR Code / EMV) conforme manual do Banco Central. */

export interface PixData {
  key: string;
  name: string;
  city: string;
}

/** Lê o campo pix da empresa; devolve null quando não configurado. */
export function pixFromOrg(org: unknown): PixData | null {
  const p = (org as { pix?: Record<string, unknown> } | null)?.pix;
  const key = typeof p?.["key"] === "string" ? p["key"].trim() : "";
  if (!key) return null;
  return {
    key,
    name: (typeof p?.["name"] === "string" && p["name"].trim()) || "NESTOR CORTE PRO",
    city: (typeof p?.["city"] === "string" && p["city"].trim()) || "SAO PAULO",
  };
}

function emv(id: string, value: string): string {
  return id + String(value.length).padStart(2, "0") + value;
}

function crc16(str: string): string {
  let crc = 0xffff;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

function sanitize(s: string, max: number): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // remove acentos (combining diacritics)
    .replace(/[^A-Za-z0-9 .\-]/g, "")
    .trim()
    .toUpperCase()
    .slice(0, max);
}

/** Monta o payload BR Code. Valor em reais; omitido/0 = QR sem valor (cliente digita). */
export function buildPixPayload(pix: PixData, amount?: number | null): string {
  const gui = emv("00", "BR.GOV.BCB.PIX") + emv("01", pix.key.trim());
  const merchant = emv("59", sanitize(pix.name, 25) || "RECEBEDOR");
  const city = emv("60", sanitize(pix.city, 15) || "BRASIL");
  const value = amount && amount > 0 ? emv("54", amount.toFixed(2)) : "";
  const payload =
    emv("00", "01") + // payload format
    emv("26", gui) + // merchant account info (Pix)
    emv("52", "0000") + // merchant category
    emv("53", "986") + // BRL
    value +
    emv("58", "BR") +
    merchant +
    city +
    emv("62", emv("05", "***")) + // txid estático
    "6304";
  return payload + crc16(payload);
}
