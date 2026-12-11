const MAX_SCENE_BYTES = 80 * 1024 * 1024;

export function openPromobArchive(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  const data = new DataView(buffer);
  const decoder = new TextDecoder("utf-8");
  if (bytes.length < 22) throw new Error("Arquivo .promob incompleto.");

  let end = bytes.length - 22;
  for (; end >= Math.max(0, bytes.length - 65557); end--) {
    if (data.getUint32(end, true) === 0x06054b50 && end + 22 + data.getUint16(end + 20, true) === bytes.length) break;
  }
  if (end < Math.max(0, bytes.length - 65557)) throw new Error("Este arquivo .promob não possui a estrutura ZIP suportada.");

  let position = data.getUint32(end + 16, true);
  const count = data.getUint16(end + 10, true);
  if (count === 65535 || position === 0xffffffff) throw new Error("Esta versão ZIP64 não é suportada.");
  const entries = new Map<string, { flags: number; method: number; compressed: number; size: number; offset: number }>();
  for (let i = 0; i < count; i++) {
    if (position + 46 > end || data.getUint32(position, true) !== 0x02014b50) throw new Error("Estrutura interna do arquivo inválida.");
    const nameLength = data.getUint16(position + 28, true);
    const next = position + 46 + nameLength + data.getUint16(position + 30, true) + data.getUint16(position + 32, true);
    if (next > end) throw new Error("Estrutura interna do arquivo inválida.");
    const name = decoder.decode(bytes.subarray(position + 46, position + 46 + nameLength)).replaceAll("\\", "/");
    if (entries.has(name)) throw new Error("O arquivo contém entradas duplicadas.");
    entries.set(name, {
      flags: data.getUint16(position + 8, true), method: data.getUint16(position + 10, true),
      compressed: data.getUint32(position + 20, true), size: data.getUint32(position + 24, true),
      offset: data.getUint32(position + 42, true),
    });
    position = next;
  }

  async function read(name: string, limit: number): Promise<Uint8Array<ArrayBuffer>> {
    const entry = entries.get(name);
    if (!entry || entry.offset + 30 > end || data.getUint32(entry.offset, true) !== 0x04034b50) {
      throw new Error("Entrada compactada inválida no arquivo .promob.");
    }
    if (entry.flags & 1) throw new Error("Arquivos protegidos por senha não são suportados.");
    if (entry.size > limit) throw new Error("O conteúdo do arquivo .promob excede o limite de importação.");
    const start = entry.offset + 30 + data.getUint16(entry.offset + 26, true) + data.getUint16(entry.offset + 28, true);
    if (start + entry.compressed > end) throw new Error("Arquivo incompleto.");
    const section = bytes.subarray(start, start + entry.compressed);
    if (entry.method === 0 && section.length === entry.size) return section;
    if (entry.method !== 8) throw new Error("Método de compactação não suportado.");

    const reader = new Blob([section]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
    const result = new Uint8Array(entry.size);
    let size = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (size + value.byteLength > result.length) {
          await reader.cancel();
          throw new Error("O tamanho descompactado diverge do arquivo .promob.");
        }
        result.set(value, size);
        size += value.byteLength;
      }
    } finally {
      reader.releaseLock();
    }
    if (size !== result.length) throw new Error("O tamanho descompactado diverge do arquivo .promob.");
    return result;
  }

  return {
    names: [...entries.keys()],
    read,
    async readText(name: string, limit: number) { return decoder.decode(await read(name, limit)); },
  };
}

export type PromobArchive = ReturnType<typeof openPromobArchive>;

export async function readPromobSceneXml(archive: PromobArchive) {
  const scenes = archive.names.filter((name) => /\.ambient3d$/i.test(name));
  if (!scenes.length) throw new Error("Nenhuma cena ambient3d foi encontrada no arquivo.");
  if (scenes.length > 1) throw new Error("O arquivo contém várias cenas 3D. Exporte um projeto com uma única cena.");
  return archive.readText(scenes[0]!, MAX_SCENE_BYTES);
}
