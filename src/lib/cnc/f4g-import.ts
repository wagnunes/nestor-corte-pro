/**
 * Importação de programas Felder F4Integrate (.f4g) — um arquivo = uma peça.
 * Lê [header] (l/h/t), campos de etiqueta {Campo}=|'valor'| e furos G81.
 * Comandos não interpretados com segurança (G231, G241, G107...) são ignorados
 * com aviso — nunca inventados.
 */
import { NOT_INFORMED, type CNCOperation, type Piece } from "./types";
import { hasSelfIntersection } from "./geometry";
import { f4gOperationSignature } from "./format4-operation-proof";
import { parseF4gG81Line } from "./format4-g81";

export interface F4gResult {
  piece: Piece;
  warnings: string[];
}

const num = (v: string | undefined): number | null => {
  if (v === undefined) return null;
  const s = v.replace(/(\d),(\d)/g, "$1.$2").replace(/;\d$/, "").replace(/\s+/g, "");
  const n = Number(s);
  if (Number.isFinite(n)) return n;
  // Expressão simples de soma/subtração (ex.: cabeçalho "l=956+10" → 966).
  if (/^[+-]?\d+(\.\d+)?([+-]\d+(\.\d+)?)+$/.test(s)) {
    const sum = s.match(/[+-]?\d+(\.\d+)?/g)!.reduce((a, b) => a + Number(b), 0);
    return Number.isFinite(sum) ? sum : null;
  }
  return null;
};

/** Comandos de modo/estado do F4Integrate que não viram usinagens internas. */
const IGNORED_CODES = new Set(["17", "40", "41", "42", "43", "49", "107", "241"]);

export function parseF4g(text: string, fileName: string): F4gResult {
  // "//" = comentário na Felder: a operação está desativada e não é usinada.
  let commented = 0;
  // Exceção: contorno nomeado (G100 L"nome") + macro G210 P"nome" são reativados —
  // o rebaixo vira bolso (POCKET) na profundidade da G210, mesmo comentado.
  const labels = new Set([...text.matchAll(/G210P"([^"]+)"/g)].map((m) => m[1]!));
  let inLabeled = false;
  const lines = text.split(/\r?\n/).map((l) => {
    const t = l.trim();
    if (t.startsWith("//")) {
      const body = t.replace(/^\/\/\s*/, "");
      const lm = body.match(/G100.*?L"([^"]+)"/);
      if (lm) inLabeled = labels.has(lm[1]!);
      else if (/G100(?!\d)/.test(body) || !/^G[123](?!\d)|^G17/.test(body)) inLabeled = false;
      const g210 = body.match(/G210P"([^"]+)"/);
      if (inLabeled || (g210 && labels.has(g210[1]!))) return body;
      commented++; return "";
    }
    inLabeled = false;
    if (/^[GM]/i.test(t) && t.includes("//")) { commented++; return l.slice(0, l.indexOf("//")); }
    return l;
  });
  const header: Record<string, string> = {};
  const fields: Record<string, string | null> = {};
  let inHeader = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (/^\[header\]$/i.test(line)) { inHeader = true; continue; }
    if (/^\[\/header\]$/i.test(line)) { inHeader = false; continue; }
    if (inHeader) {
      const m = line.match(/^(\w+)\s*=\s*(.*)$/);
      if (m) header[m[1]!.toLowerCase()] = m[2]!.replace(/^'(.*)'$/, "$1");
      continue;
    }
    const f = line.match(/^\{(\w+)\}\s*=\s*\|'(.*)'\|/);
    if (f) fields[f[1]!.toLowerCase()] = f[2]!.trim() || null;
  }

  if (header["isinch"] === "1") throw new Error(`${fileName}: programa em polegadas não é suportado.`);
  const width = num(header["l"]);
  const height = num(header["h"]);
  const thickness = num(header["t"]);
  if (!width || width <= 0 || !height || height <= 0) {
    throw new Error(`${fileName}: cabeçalho sem medidas válidas (l/h).`);
  }

  const code = fileName.replace(/\.f4g$/i, "");
  const id = `f4g_${code}_${Date.now().toString(36)}`;
  const operations: CNCOperation[] = [];
  const warnings: string[] = [];
  if (commented > 0) warnings.push(`${fileName}: ${commented} linha(s) comentada(s) com "//" ignorada(s) (operações desativadas no programa).`);

  const paths = parseG100Paths(lines, thickness, fileName, warnings);
  const skip = paths.skip;
  lines.forEach((raw, i) => {
    if (skip.has(i)) return;
    const line = decComma(raw.trim());
    if (/^(END)?TRANSLATE\b/i.test(line)) return;
    const g = line.match(/G(\d{2,3})(?!\d)/g)?.map((s) => s.slice(1)).filter((c) => c !== "90" && c !== "91");
    if (!g?.length) return;
    // Comandos de modo/estado do F4Integrate, sem usinagem interna:
    // G17 plano XY; G40/G41/G42 cancelamento e compensação de ferramenta
    // (o Nestor aplica a compensação própria no corte externo);
    // G43/G49 compensação de comprimento de ferramenta.
    // Um comando de modo G17/G40/G42 pode compartilhar a linha com uma
    // usinagem ativa G231/G81. Ignorar apenas linhas compostas
    // EXCLUSIVAMENTE por códigos de estado, nunca a usinagem associada.
    if (g.every((c) => IGNORED_CODES.has(c))) return;
    if (g.includes("210") && paths.channels.size) return; // aplicada ao contorno nomeado
    if (g.includes("81")) {
      // Missing Z may use the user-authorized marking default, but the
      // documentary parser and every other importer keep their own rules.
      const missingZ = !/Z/i.test(line);
      const parsed = parseF4gG81Line(missingZ ? `${line}Z0` : line);
      if (!parsed) {
        // Nunca descartar silenciosamente um G81 ativo desconhecido.
        operations.push({
          id: `${id}_op${operations.length + 1}`, pieceId:id,type:"CUSTOM",
          x:null,y:null,width:null,height:null,diameter:null,depth:null,angle:null,
          face:"unknown",tool:null,
          metadata:{source:"f4g",line:i+1,format4UnsupportedCommand:"G81",format4RawG81:raw.trim()},
        });
        warnings.push(`${fileName} linha ${i+1}: G81 não interpretado; preservado para revisão, sem furação inventada.`);
        return;
      }
      const originalDepth = parsed.simpleBlindZ && parsed.algebraicZ!==null ? -parsed.algebraicZ : null;
      const knownThickness = thickness!==null && thickness>0;
      // Amostra 227438.f4g: o operador identifica estes Ø4 como passantes.
      // Reconhecer apenas a variante observada, sem generalizar ;1 ou interpretar
      // a soma algébrica de Z como profundidade física de máquina.
      const sampleThrough = !missingZ && header["isinch"] === "0" &&
        thickness === 15 && (header["offsetz"] === undefined || num(header["offsetz"]) === 0) &&
        /^G90G81/i.test(line) && !parsed.relativeCoordinates &&
        parsed.modifier === 1 && parsed.diameterMm === 4 &&
        parsed.xMm !== null && parsed.yMm !== null &&
        parsed.zExpression === "-15.5+5.5";
      const through = sampleThrough || (originalDepth!==null && knownThickness && originalDepth >= thickness);
      const marking = !sampleThrough && originalDepth===null && !parsed.relativeCoordinates &&
        parsed.xMm!==null && parsed.yMm!==null && thickness!==null && thickness>2;
      // Profundidade nominal da peça (não é Z de máquina nem sobrecurso).
      const depth = sampleThrough ? thickness : marking ? 2 : originalDepth;
      const verifiedSyntax = marking || (depth!==null && knownThickness && !through);
      if (sampleThrough) {
        warnings.push(`${fileName} linha ${i+1}: G81 Ø4 identificado como passante de 15 mm pela amostra 227438.f4g informada pelo operador. ` +
          "Profundidade nominal igual à espessura; Z físico, ferramenta e comando de máquina continuam pendentes de homologação.");
      } else if (marking) {
        warnings.push(`${fileName} linha ${i+1}: G81 Ø${parsed.diameterMm} convertido em marcação cega de 2 mm na face TOP, conforme regra autorizada pelo usuário; ` +
          "profundidade original não definida. O comando original foi preservado apenas para auditoria.");
      } else if (!verifiedSyntax) {
        warnings.push(`${fileName} linha ${i+1}: G81 ;${parsed.modifier} Z${parsed.zExpression} preservado; sem profundidade de furação homologada. ` +
          `Furo Ø${parsed.diameterMm} mm, X=${parsed.xMm ?? "NÃO INFORMADO"}, Y=${parsed.yMm ?? "NÃO INFORMADO"}. ` +
          "Confirme a profundidade física e a face no F4Integrate antes de gerar CNC: o modificador e a expressão Z não comprovam esses dados. " +
          "Z positivo não será convertido em profundidade; o Outfit −0,2 mm não comprova passagem.");
      }
      operations.push({
        id: `${id}_op${operations.length + 1}`,
        pieceId:id,
        // HOLE = sem distinção cego/passante comprovada para o modificador ou Z.
        type: through ? "THROUGH_HOLE" : verifiedSyntax ? "BLIND_HOLE" : "HOLE",
        x:parsed.xMm,y:parsed.yMm,width:null,height:null,diameter:parsed.diameterMm,
        depth:verifiedSyntax || through ? depth : null,
        angle:null,face:verifiedSyntax || through ? "TOP" : "unknown",tool:null,
        metadata:{
          source:"f4g",line:i+1,format4RawG81:raw.trim(),
          format4G81Modifier:parsed.modifier,format4ZExpression:parsed.zExpression,
          format4ZAlgebraic:parsed.algebraicZ,
          format4G81Unverified:!verifiedSyntax,
          ...(sampleThrough ? { format4ThroughImportReference: "227438.f4g", format4ThroughNominalDepth: true } : {}),
          ...(marking ? { format4MarkingDepthDefault: 2, format4MarkingAuthorized: true } : {}),
          ...(missingZ ? { format4ZExpression: null, format4ZAlgebraic: null } : {}),
        },
      });
      return;
    }
    if (g.includes("231")) {
      // Canal: X/Y = início no eixo do canal, K = comprimento (ao longo de X), P = largura, Z = profundidade.
      const x = num(line.match(/X\s*(-?[\d.]+)/)?.[1]);
      const y = num(line.match(/Y\s*(-?[\d.]+)/)?.[1]);
      const z = num(line.match(/Z([+-]?[\d.]+)/)?.[1]);
      const k = num(line.match(/K([\d.]+)/)?.[1]);
      const p = num(line.match(/P([\d.]+)/)?.[1]);
      if (x === null || y === null || z === null || k === null || p === null || k <= 0 || p <= 0) {
        // Nunca descartar silenciosamente um canal ATIVO com expressões ou
        // variante não interpretada: manter pendência para impedir exportação.
        warnings.push(`${fileName} linha ${i + 1}: canal G231 não interpretado; exige revisão antes de exportar.`);
        operations.push({
          id:`${id}_op${operations.length+1}`,pieceId:id,type:"CUSTOM",
          x:null,y:null,width:null,height:null,diameter:null,depth:null,angle:null,
          face:"unknown",tool:null,
          metadata:{source:"f4g",line:i+1,format4UnsupportedCommand:"G231",format4RawCommand:raw.trim()},
        });
        return;
      }
      // G231 descreve a trajetória completa da ferramenta: não recortar à borda.
      // Coordenadas negativas ou além da chapa são as saídas de usinagem
      // necessárias para que o canal rompa completamente a extremidade.
      const x0 = x, x1 = x + k;
      const y0 = y - p / 2, y1 = y + p / 2;
      if (x1 <= 0 || x0 >= width || y1 <= 0 || y0 >= height) {
        // Uma usinagem ativa fora do retângulo pode revelar orientação,
        // deslocamento ou referência de origem incorreta. Não descartá-la.
        warnings.push(`${fileName} linha ${i + 1}: canal G231 fora da peça; preservado como pendência bloqueante.`);
        operations.push({
          id:`${id}_op${operations.length+1}`,pieceId:id,type:"CUSTOM",
          x:null,y:null,width:null,height:null,diameter:null,depth:null,angle:null,
          face:"unknown",tool:null,
          metadata:{source:"f4g",line:i+1,format4UnsupportedCommand:"G231_OUTSIDE_PIECE",format4RawCommand:raw.trim()},
        });
        return;
      }
      const channel: CNCOperation = {
        id: `${id}_op${operations.length + 1}`,
        pieceId: id,
        type: "CHANNEL",
        x: x0, y: y0, width: x1 - x0, height: y1 - y0,
        diameter: null,
        depth: Math.abs(z),
        angle: 0,
        face: "TOP",
        tool: null,
        metadata: { source: "f4g", line: i + 1, format4OriginalPieceWidth: width, format4OriginalPieceHeight: height, format4OriginalPieceThickness: thickness },
      };
      // Guardar apenas o comando ATIVO, nunca linhas começadas com //.
      // A assinatura torna inválida a reutilização após mover/editar/rotacionar.
      if (!raw.trim().startsWith("//") && /^G90G231/i.test(raw.trim())) {
        channel.metadata["format4RawCommand"] = raw.trim();
        channel.metadata["format4OriginalSignature"] = f4gOperationSignature(channel);
      }
      operations.push(channel);
      return;
    }
    warnings.push(`${fileName} linha ${i + 1}: comando G${g[0]} não interpretado — ignorado.`);
  });

  // Percurso passante que envolve a peça inteira = contorno real (não é recorte interno).
  let contour: { x: number; y: number }[] | null = null;
  const TOLC = 2;
  const items = paths.items.filter((p) => {
    if (contour || !p.through || p.channelDepth !== null) return true;
    const xs = p.points.map((q) => q.x), ys = p.points.map((q) => q.y);
    // Contornos externos curvos podem não alcançar a borda superior do
    // retângulo l/h (ex.: 210665.f4g, arco até Y=1350,818 de H=1360).
    // Quando as extremidades são aproximadas, a área ajuda a distinguir
    // o perfil externo de um recorte interno.
    const tolX = Math.max(TOLC, width * 0.01);
    const tolY = Math.max(TOLC, height * 0.01);
    const left = Math.min(...xs), right = Math.max(...xs);
    const bottom = Math.min(...ys), top = Math.max(...ys);
    if (!p.closed || left > tolX || right < width - tolX || bottom > tolY || top < height - tolY) return true;
    const signedArea = p.points.reduce((area, q, k) => {
      const next = p.points[(k + 1) % p.points.length]!;
      return area + q.x * next.y - next.x * q.y;
    }, 0) / 2;
    const coversSheet = Math.abs(signedArea) >= width * height * 0.75;
    if (!coversSheet) {
      // Recortes profundos reduzem a área sem alterar as dimensões nominais.
      // Nesse caso, só aceite percursos com um segmento em cada borda real.
      const tolerance = 0.05;
      const followsEdge = (axis: "x" | "y", value: number) => p.points.some((point, index) => {
        const next = p.points[(index + 1) % p.points.length]!;
        return Math.abs(point[axis] - value) < tolerance && Math.abs(next[axis] - value) < tolerance &&
          Math.hypot(point.x - next.x, point.y - next.y) > tolerance;
      });
      if (Math.abs(signedArea) < 1 || left < -tolerance || right > width + tolerance ||
          bottom < -tolerance || top > height + tolerance ||
          !followsEdge("x", 0) || !followsEdge("x", width) || !followsEdge("y", 0) || !followsEdge("y", height) ||
          hasSelfIntersection({ kind: "polyline", closed: true, points: p.points })) return true;
    }
    const pts = p.points.map((q) => ({ x: Math.min(width, Math.max(0, q.x)), y: Math.min(height, Math.max(0, q.y)) }));
    const area = pts.reduce((a, q, k) => { const n = pts[(k + 1) % pts.length]!; return a + q.x * n.y - n.x * q.y; }, 0);
    contour = area < 0 ? pts.reverse() : pts;
    return false;
  });
  for (const p of items) {
    const xs = p.points.map((q) => q.x), ys = p.points.map((q) => q.y);
    const x0 = Math.min(...xs), y0 = Math.min(...ys);
    operations.push({
      id: `${id}_op${operations.length + 1}`,
      pieceId: id,
      type: p.channelDepth !== null ? "POCKET" : p.through ? "INNER_CUT" : "RECESS",
      x: x0, y: y0, width: Math.max(...xs) - x0, height: Math.max(...ys) - y0,
      diameter: null,
      depth: p.channelDepth ?? (p.through ? thickness : p.depth),
      angle: 0,
      face: "TOP",
      tool: null,
      metadata: {
        source: "f4g", line: p.line, name: p.name,
        points: p.points.map((q) => `${+q.x.toFixed(3)},${+q.y.toFixed(3)}`).join(" "),
      },
    });
  }

  const qty = num(fields["quantity"] ?? undefined);
  const piece: Piece = {
    id,
    code,
    name: fields["peca"] ?? fields["programname"] ?? code,
    material: fields["material"] ?? fields["chapa"] ?? NOT_INFORMED,
    thickness,
    width,
    height,
    quantity: qty && qty >= 1 ? Math.round(qty) : 1,
    grainDirection: "unknown",
    rotationLocked: false,
    edgeBanding: { top: false, bottom: false, left: false, right: false },
    face: "TOP",
    operations,
    contour,
    origin: { file: fileName, line: null, jsonPath: null },
  };
  return { piece, warnings };
}

/** Converte vírgula decimal (723,5 → 723.5) sem tocar nos separadores ";". */
export const decComma = (s: string) => s.replace(/(\d),(\d)/g, "$1.$2");

interface F4gPath { line: number; name: string; label: string | null; channelDepth: number | null; depth: number; through: boolean; closed: boolean; points: { x: number; y: number }[] }

/** Profundidade a partir do Z (aceita expressão com T = espessura, ex.: (-T-0.2)). */
function zDepth(expr: string, t: number | null): number | null {
  const e = expr.replace(/[()]/g, "");
  if (/t/i.test(e)) {
    if (t === null) return null;
    const v = Number(e.replace(/t/gi, String(t)).replace(/--/g, "+").match(/^[-+\d.]+$/) ? evalSimple(e.replace(/t/gi, String(t))) : NaN);
    return Number.isFinite(v) ? Math.abs(v) : null;
  }
  const v = Number(e);
  return Number.isFinite(v) ? Math.abs(v) : null;
}
function evalSimple(e: string): number {
  const terms = e.match(/[+-]?[\d.]+/g);
  return terms ? terms.reduce((a, b) => a + Number(b), 0) : NaN;
}

const ZRE = /Z(\([^)]*\)|[+-]?[\d.]+)/i;

/** Lê blocos G100 (percursos fresados) com G1/G2/G3; arcos são discretizados. */
function parseG100Paths(lines: string[], t: number | null, fileName: string, warnings: string[]) {
  const items: F4gPath[] = [];
  const skip = new Set<number>();
  let cur: (F4gPath & { z: number | null }) | null = null;
  const channels = new Map<string, number>();
  for (const raw of lines) {
    const l = decComma(raw);
    const m = l.match(/G210P"([^"]+)"/);
    const z = l.match(/Z([+-]?[\d.]+)/);
    if (m && z) channels.set(m[1]!, Math.abs(Number(z[1])));
  }
  const close = () => {
    if (cur && cur.points.length >= 3 && cur.z !== null) {
      const through = t !== null && cur.z >= t;
      const cd = cur.label ? channels.get(cur.label) ?? null : null;
      items.push({ line: cur.line, name: cur.name, label: cur.label, channelDepth: cd, depth: cur.z, through, closed: Math.hypot(cur.points[0]!.x - cur.points[cur.points.length - 1]!.x, cur.points[0]!.y - cur.points[cur.points.length - 1]!.y) < 0.05, points: cur.points });
    } else if (cur) warnings.push(`${fileName} linha ${cur.line}: percurso G100 incompleto ignorado.`);
    cur = null;
  };
  lines.forEach((raw, i) => {
    const line = decComma(raw.trim());
    if (/^TRANSLATE\b/i.test(line)) {
      const m = line.match(/E\s*([-\d.]+)\s*C\s*([-\d.]+)\s*R\s*([-\d.]+)/i);
      if (m && (m[1] !== "1" || m[2] !== "0" || m[3] !== "0")) warnings.push(`${fileName} linha ${i + 1}: TRANSLATE com deslocamento/repetição não suportado — percursos lidos sem transformação.`);
      return;
    }
    if (/^ENDTRANSLATE/i.test(line)) { close(); return; }
    if (/G100(?!\d)/.test(line)) {
      close();
      const x = num(line.match(/X\s*(-?[\d.]+)/)?.[1]), y = num(line.match(/Y\s*(-?[\d.]+)/)?.[1]);
      const zm = line.match(ZRE);
      skip.add(i);
      if (x === null || y === null) { warnings.push(`${fileName} linha ${i + 1}: G100 sem X/Y ignorado.`); return; }
      cur = { line: i + 1, name: line.match(/#\s*(.*)$/)?.[1]?.trim() || "percurso", label: line.match(/L"([^"]+)"/)?.[1] ?? null, channelDepth: null, depth: 0, through: false, closed: false, z: zm ? zDepth(zm[1]!, t) : null, points: [{ x, y }] };
      return;
    }
    if (!cur) return;
    const gm = line.match(/G([123])(?!\d)/g);
    const mv = gm?.map((g) => g.slice(1)).find((c) => c === "1" || c === "2" || c === "3");
    if (!mv) { close(); return; }
    skip.add(i);
    const prev = cur.points[cur.points.length - 1]!;
    const x = num(line.match(/X\s*(-?[\d.]+)/)?.[1]) ?? prev.x;
    const y = num(line.match(/Y\s*(-?[\d.]+)/)?.[1]) ?? prev.y;
    const zm = line.match(ZRE);
    if (zm) { const z = zDepth(zm[1]!, t); if (z !== null) cur.z = cur.z === null ? z : Math.max(cur.z, z); }
    if (mv === "1") { cur.points.push({ x, y }); return; }
    const cw = mv === "2";
    let cx: number | null = null, cy: number | null = null;
    // G2.3/G3.3 (F4Integrate): arco por 3 pontos — U/V = ponto de passagem.
    const three = /G[23]\.3/.test(line);
    const um = three ? num(line.match(/U(-?[\d.]+)/)?.[1]) : null;
    const vm = three ? num(line.match(/V(-?[\d.]+)/)?.[1]) : null;
    if (three && um !== null && vm !== null) {
      const ax = prev.x, ay = prev.y, bx = um, by = vm;
      const d = 2 * (ax * (by - y) + bx * (y - ay) + x * (ay - by));
      if (Math.abs(d) > 1e-9) {
        const a2 = ax * ax + ay * ay, b2 = bx * bx + by * by, c2 = x * x + y * y;
        cx = (a2 * (by - y) + b2 * (y - ay) + c2 * (ay - by)) / d;
        cy = (a2 * (x - bx) + b2 * (ax - x) + c2 * (bx - ax)) / d;
      }
    } else {
    const im = line.match(/I(-?[\d.]+)(;1)?/), jm = line.match(/J(-?[\d.]+)(;1)?/);
    if (im && jm) {
      cx = Number(im[1]) + (im[2] ? 0 : prev.x);
      cy = Number(jm[1]) + (jm[2] ? 0 : prev.y);
    } else {
      const r = num(line.match(/R\(([^)]*)\)/)?.[1] ? String(evalDiv(line.match(/R\(([^)]*)\)/)![1]!)) : line.match(/R(-?[\d.]+)/)?.[1]);
      if (r !== null) {
        const mx = (prev.x + x) / 2, my = (prev.y + y) / 2, dx = x - prev.x, dy = y - prev.y;
        const d = Math.hypot(dx, dy), h = Math.sqrt(Math.max(0, r * r - (d / 2) ** 2));
        const s = (cw ? 1 : -1) * (r > 0 ? 1 : -1);
        cx = mx + (s * h * dy) / d; cy = my - (s * h * dx) / d;
      }
    }
    }
    if (cx === null || cy === null) { warnings.push(`${fileName} linha ${i + 1}: arco sem centro — tratado como reta.`); cur.points.push({ x, y }); return; }
    const rad = Math.hypot(prev.x - cx, prev.y - cy);
    let a0 = Math.atan2(prev.y - cy, prev.x - cx), a1 = Math.atan2(y - cy, x - cx);
    let dirCw = cw;
    if (three && um !== null && vm !== null) {
      // Sentido definido pelo ponto de passagem U/V (independe da convenção G2/G3).
      let am = Math.atan2(vm - cy, um - cx), e = a1;
      while (e <= a0) e += 2 * Math.PI;
      while (am <= a0) am += 2 * Math.PI;
      dirCw = !(am < e);
    }
    if (dirCw) { while (a1 >= a0) a1 -= 2 * Math.PI; } else { while (a1 <= a0) a1 += 2 * Math.PI; }
    const n = Math.max(8, Math.ceil(Math.abs(a1 - a0) * rad / 2));
    for (let k = 1; k <= n; k++) {
      const a = a0 + ((a1 - a0) * k) / n;
      cur.points.push(k === n ? { x, y } : { x: cx + rad * Math.cos(a), y: cy + rad * Math.sin(a) });
    }
  });
  close();
  for (const p of items) {
    const f = p.points[0]!, l = p.points[p.points.length - 1]!;
    if (Math.hypot(f.x - l.x, f.y - l.y) < 0.01) p.points.pop();
  }
  return { items, skip, channels };
}
function evalDiv(e: string): number {
  const m = e.match(/^\s*([\d.]+)\s*\/\s*([\d.]+)\s*$/);
  return m ? Number(m[1]) / Number(m[2]) : Number(e);
}
