/** Canal G231 somente quando oriundo de comando ativo, simples e sem alterações.
 * Sem catálogo homologado no F4Toolbox, NUNCA inventa instruções de canal.
 */
import type { CNCOperation } from "./types";
import { classifyFormat4Partial15mm, isFormat4Blind15, isFormat4Partial15PilotAllowed } from "./format4-partial-15mm";

export function f4gOperationSignature(op: CNCOperation): string {
  return JSON.stringify([
    op.pieceId,op.type,op.face,op.x,op.y,op.width,op.height,
    op.depth,op.diameter,op.angle,
  ]);
}

const channelGrammar = /^G90G231T1004X\s*(-?\d+(?:[.,]\d+)?)Y\s*(-?\d+(?:[.,]\d+)?)Z-(\d+(?:[.,]\d+)?)U(?:1|7)K(\d+(?:[.,]\d+)?)P(\d+(?:[.,]\d+)?)R3O0W1S0;20$/;

export function validatedOriginalG231(op: CNCOperation): string | null {
  if (op.type !== "CHANNEL" || op.face !== "TOP" || op.angle !== 0 ||
      op.metadata["source"] !== "f4g") return null;
  const raw=op.metadata["format4RawCommand"];
  const proof=op.metadata["format4OriginalSignature"];
  if (typeof raw !== "string" || typeof proof !== "string" ||
      proof !== f4gOperationSignature(op) || raw.length>250) return null;
  const match=raw.match(channelGrammar);
  if (!match) return null; // Nunca reativar //, aceitar expressões ou instruções não reconhecidas.
  const parts = match.slice(1);
  if (parts.length !== 5 || parts.some((v) => typeof v !== "string")) return null;
  const nums = parts.map((v) => Number(v.replace(",", ".")));
  const [x,y,z,k,p] = nums as [number, number, number, number, number];
  if (!nums.every((v) => Number.isFinite(v)) ||
      ![z,k,p].every((v) => v > 0) || ![op.x,op.y,op.width,op.height,op.depth].every((v) => v !== null && Number.isFinite(v))) return null;
  const same=(a:number,b:number)=>Math.abs(a-b)<0.005;
  if (!same(op.x!,x) || !same(op.y!+op.height!/2,y) ||
      !same(op.width!,k) || !same(op.height!,p) || !same(op.depth!,z)) return null;
  return raw;
}

export function explainF4gOperation(op: CNCOperation, length:number, width:number, thickness:number): string | null {
  if (op.type==="CHANNEL") {
    if (!validatedOriginalG231(op))
      return "CHANNEL: comando G231 original ausente/alterado ou variante não validada; não inventar percurso";
    // Mesmo G231 idêntico não pode ser reaproveitado após mudar
    // a peça original ou sua espessura (inclui rotação/reorientação).
    const original = [
      op.metadata["format4OriginalPieceWidth"],
      op.metadata["format4OriginalPieceHeight"],
      op.metadata["format4OriginalPieceThickness"],
    ];
    if (!original.every(v=>typeof v==="number"&&Number.isFinite(v)) ||
        Math.abs((original[0] as number)-length)>0.005 ||
        Math.abs((original[1] as number)-width)>0.005 ||
        Math.abs((original[2] as number)-thickness)>0.005)
      return "CHANNEL: dimensões/espessura divergem do F4G original; reimportar a peça";
    if (op.depth===null || op.depth>=thickness || op.depth<=0)
      return "CHANNEL: profundidade inválida para a espessura";
    if (op.x===null || op.y===null || op.width===null || op.height===null ||
        op.x+op.width<=0 || op.x>=length || op.y+op.height<=0 || op.y>=width)
      return "CHANNEL: percurso sem interseção com a peça";
    return null;
  }
  if (op.metadata["source"]==="f4g" && op.metadata["format4G81Unverified"]===true)
    return "G81 original não homologado: modificador e expressão Z exigem revisão no F4Integrate";
  if (op.type==="THROUGH_HOLE" && op.diameter!==null && Number.isFinite(op.diameter) &&
      Math.abs(op.diameter-3)<=0.001)
    return "THROUGH_HOLE Ø3: broca informada como disponível, porém comando passante G81, referência Z0/LL e percurso não homologados; não converter em furo cego";
  if (!["HOLE","DRILLING","BLIND_HOLE"].includes(op.type))
    return `${op.type}: família de usinagem ainda não mapeada (furo passante/recorte não é furo cego)`;
  if (op.face!=="TOP") return `${op.type}: face ${op.face} não homologada; somente TOP`;
  if (op.x===null || op.y===null || !Number.isFinite(op.x) || !Number.isFinite(op.y))
    return `${op.type}: centro X/Y ausente ou inválido`;
  if (op.angle!==null && (!Number.isFinite(op.angle) || Math.abs(op.angle)>1e-6))
    return `${op.type}: furação inclinada/ângulo não suportado`;
  if (op.diameter===null || !Number.isFinite(op.diameter) || op.diameter<=0)
    return `${op.type}: diâmetro ausente ou inválido`;
  if (op.depth===null || !Number.isFinite(op.depth) || op.depth<=0)
    return `${op.type}: profundidade ausente ou inválida`;
  if (op.depth>=thickness) return `${op.type}: profundidade ${op.depth} mm atravessa a chapa de ${thickness} mm; exige furo passante homologado`;
  if (isFormat4Blind15(op)) {
    const geo=classifyFormat4Partial15mm(op.x,op.y,length,width);
    if(geo.geometry!=="INTERNO"){
      if(isFormat4Partial15PilotAllowed(op,length,width,thickness))
        return null; // Permite gerar G81D15 PILOTO sem mover coordenadas.
      const shape=geo.geometry==="PARCIAL_BORDA"||geo.geometry==="PARCIAL_CANTO"
        ? `intercepta ${geo.crossedEdges.join("+")} (excesso máx. ${geo.edgeOverhangMm?.toFixed(3)} mm)`
        : `geometria ${geo.geometry}; verificar origem XY`;
      return `[F4G_15MM_PARCIAL_NAO_HOMOLOGADO] ${op.type}: Ø15 fora das condições geométricas do pós piloto; ${shape}; verificar face TOP, centro dentro da peça, profundidade cega e UL`;
    }
  }
  if (!isFormat4Blind15(op) &&
      (op.x-op.diameter/2 < -1e-6 || op.x+op.diameter/2>length+1e-6 ||
       op.y-op.diameter/2 < -1e-6 || op.y+op.diameter/2>width+1e-6))
    return `${op.type}: furo Ø${op.diameter} invade a borda; não há mapeamento confirmado para furo parcial`;
  return null;
}
