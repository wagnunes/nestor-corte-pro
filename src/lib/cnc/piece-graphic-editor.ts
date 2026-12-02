/** Geometria do editor gráfico da peça. Não gera nem reinterpreta comandos CNC. */
import { decodePoints, type Point } from "./geometry";
import { dxfContourBounds, editDxfContourOperation, importedDxfContourPoints } from "./dxf-piece-contours";
import type { CNCOperation, Face, Piece } from "./types";

export type GraphicTool = "pan" | "select" | "hole" | "slot";
export type GraphicResult = { operations: CNCOperation[]; error: string | null };
export type GraphicPoint = Point;
const HOLES = new Set(["HOLE", "THROUGH_HOLE", "BLIND_HOLE", "DRILLING", "HINGE", "MINIFIX", "DOWEL"]);
const RECTANGLES = new Set(["SLOT", "CHANNEL", "POCKET", "RECESS"]);
const EPS = 1e-6;
const roundMm = (n: number) => Math.round(n * 1000) / 1000;
const valid = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

export function graphicEditable(op: CNCOperation): boolean {
  if (!valid(op.x) || !valid(op.y)) return false;
  if (op.metadata["points"] != null || op.metadata["path"] != null ||
      op.metadata["format4RawCommand"] != null || op.metadata["source"] === "f4g" ||
      (op.angle != null && Math.abs(op.angle) > EPS)) return false;
  if (HOLES.has(op.type)) return valid(op.diameter) && op.diameter > 0;
  if (RECTANGLES.has(op.type)) return valid(op.width) && op.width > 0 &&
    valid(op.height) && op.height > 0;
  return false;
}

const distanceSegment = (p: Point, a: Point, b: Point) => {
  const vx = b.x - a.x, vy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / (vx * vx + vy * vy || 1)));
  return Math.hypot(p.x - a.x - t * vx, p.y - a.y - t * vy);
};
const edges = (poly: Point[]) => poly.map((p, i) => [p, poly[(i + 1) % poly.length]!] as const);
const pointInside = (p: Point, poly: Point[]) => {
  if (edges(poly).some(([a, b]) => distanceSegment(p, a, b) <= EPS)) return true;
  let inside = false;
  for (const [a, b] of edges(poly)) {
    if ((a.y > p.y) !== (b.y > p.y) &&
        p.x < a.x + (p.y - a.y) * (b.x - a.x) / (b.y - a.y)) inside = !inside;
  }
  return inside;
};
const cross = (a: Point, b: Point, c: Point) =>
  (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const intersects = (a: Point, b: Point, c: Point, d: Point) => {
  const ab1 = cross(a, b, c), ab2 = cross(a, b, d);
  const cd1 = cross(c, d, a), cd2 = cross(c, d, b);
  return ((ab1 > EPS && ab2 < -EPS) || (ab1 < -EPS && ab2 > EPS)) &&
    ((cd1 > EPS && cd2 < -EPS) || (cd1 < -EPS && cd2 > EPS));
};

export function graphicOperationAnchor(op: CNCOperation): Point | null {
  const points = importedDxfContourPoints(op);
  if (points.length >= 3) {
    const { minX, minY } = dxfContourBounds(points);
    return { x: minX, y: minY };
  }
  return graphicEditable(op) ? { x: op.x!, y: op.y! } : null;
}

export function hitGraphicOperation(op: CNCOperation, at: Point, tolerance: number): boolean {
  const points = importedDxfContourPoints(op);
  if (points.length >= 3)
    return pointInside(at, points) || edges(points).some(([a, b]) => distanceSegment(at, a, b) <= tolerance);
  if (!graphicEditable(op)) return false;
  if (op.diameter != null && op.diameter > 0)
    return Math.hypot(op.x! - at.x, op.y! - at.y) <= Math.max(op.diameter / 2, tolerance);
  return at.x >= op.x! - tolerance && at.x <= op.x! + op.width! + tolerance &&
    at.y >= op.y! - tolerance && at.y <= op.y! + op.height! + tolerance;
}
const bounds = (op: CNCOperation): {x: number; y: number; width: number; height: number} | null => {
  if (!graphicEditable(op)) return null;
  const x = op.x!, y = op.y!;
  if (HOLES.has(op.type)) {
    const radius = op.diameter! / 2;
    return { x: x - radius, y: y - radius, width: radius * 2, height: radius * 2 };
  }
  return { x, y, width: op.width!, height: op.height! };
};
const contourFor = (piece: Piece): Point[] => {
  const w = piece.width!, h = piece.height!;
  return piece.contour?.length && piece.contour.length >= 3
    ? piece.contour : [{x:0,y:0},{x:w,y:0},{x:w,y:h},{x:0,y:h}];
};
const internalVoids = (piece: Piece): Point[][] => {
  if (!valid(piece.thickness) || piece.thickness <= 0) return [];
  return piece.operations.flatMap(op => {
    if (!["INNER_CUT", "RECESS"].includes(op.type) ||
        !valid(op.depth) || op.depth < piece.thickness! - EPS) return [];
    const poly = decodePoints(op.metadata["points"]);
    if (poly.length >= 3) return [poly];
    if (valid(op.x) && valid(op.y) && valid(op.width) && valid(op.height) &&
        op.width > 0 && op.height > 0) {
      return [[{x:op.x,y:op.y},{x:op.x+op.width,y:op.y},
        {x:op.x+op.width,y:op.y+op.height},{x:op.x,y:op.y+op.height}]];
    }
    return [];
  });
};

/** Conservador: o volume físico inteiro fica dentro do contorno e fora dos vazios.
 * Rasgos que rompem a borda podem continuar editáveis pelos campos numéricos existentes. */
export function validateGraphicPlacement(piece: Piece, op: CNCOperation): string | null {
  if (!graphicEditable(op)) return "Esta operação contém geometria, comando importado ou orientação que exige edição técnica.";
  if (!valid(piece.width) || !valid(piece.height) || piece.width <= 0 || piece.height <= 0)
    return "Dimensões da peça indisponíveis.";
  const b = bounds(op)!;
  if (b.x < -EPS || b.y < -EPS ||
      b.x + b.width > piece.width + EPS || b.y + b.height > piece.height + EPS)
    return "A usinagem ultrapassa os limites da peça.";
  const outer = contourFor(piece);
  const voids = internalVoids(piece);
  if (HOLES.has(op.type)) {
    const center = {x:op.x!,y:op.y!};
    const radius = op.diameter! / 2;
    if (!pointInside(center, outer) || edges(outer).some(([a,z]) => distanceSegment(center,a,z) + EPS < radius))
      return "O diâmetro do furo ultrapassa o contorno real da peça.";
    for (const v of voids) {
      if (pointInside(center,v) || edges(v).some(([a,z])=>distanceSegment(center,a,z) < radius - EPS))
        return "O furo invade um recorte passante existente.";
    }
  } else {
    const corners: Point[] = [
      {x:b.x,y:b.y}, {x:b.x+b.width,y:b.y},
      {x:b.x+b.width,y:b.y+b.height}, {x:b.x,y:b.y+b.height},
    ];
    if (corners.some(p=>!pointInside(p,outer)) ||
        edges(corners).some(([a,z])=>edges(outer).some(([v,w])=>intersects(a,z,v,w))))
      return "O rasgo ultrapassa o contorno real da peça.";
    for (const v of voids) {
      if (corners.some(p=>pointInside(p,v)) || v.some(p=>pointInside(p,corners)) ||
          edges(corners).some(([a,z])=>edges(v).some(([c,d])=>intersects(a,z,c,d))))
        return "O rasgo invade um recorte passante existente.";
    }
  }
  return null;
}

export type SnapResult = { point: Point; guideX: number | null; guideY: number | null };
/** Snap independente em X/Y: cantos, centro da peça, vértices reais, centros de
 * operações e, opcionalmente, a malha de 32 mm. Limite físico em mm. */
export function snapGraphicPoint(piece: Piece, at: Point, toleranceMm: number,
  grid32 = false, excluded: readonly string[] = []): SnapResult {
  if (!valid(piece.width) || !valid(piece.height))
    return {point:at,guideX:null,guideY:null};
  const xs: number[] = [0,piece.width/2,piece.width];
  const ys: number[] = [0,piece.height/2,piece.height];
  for (const p of piece.contour ?? []) {xs.push(p.x);ys.push(p.y);}
  for (const op of piece.operations) {
    if (excluded.includes(op.id)) continue;
    const contour = importedDxfContourPoints(op);
    if (contour.length >= 3) {
      const { minX, minY, maxX, maxY } = dxfContourBounds(contour);
      xs.push(minX, maxX); ys.push(minY, maxY);
      continue;
    }
    if (!valid(op.x) || !valid(op.y)) continue;
    xs.push(op.x);ys.push(op.y);
    if (RECTANGLES.has(op.type) && valid(op.width) && valid(op.height)) {
      xs.push(op.x + op.width); ys.push(op.y + op.height);
    }
  }
  if (grid32) {
    for (let x=0;x<=piece.width;x+=32) xs.push(x);
    for (let y=0;y<=piece.height;y+=32) ys.push(y);
  }
  const near = (v:number,candidates:number[]) => {
    let result:null|number=null, distance=toleranceMm;
    for (const n of candidates) {
      if (Math.abs(n-v)<=distance) {distance=Math.abs(n-v);result=n;}
    }
    return result;
  };
  const x=near(at.x,xs),y=near(at.y,ys);
  return {point:{x:roundMm(x??at.x),y:roundMm(y??at.y)},guideX:x,guideY:y};
}

export function makeGraphicOperation(piece: Piece, kind:"hole"|"slot", at:Point,
  options:{diameter:number;length:number;slotWidth:number;depth:number;face:Face},
  createId:()=>string=()=>crypto.randomUUID()): {operation:CNCOperation|null;error:string|null} {
  if (!valid(piece.thickness) || piece.thickness<=0 || !valid(options.depth) ||
      options.depth<=0 || options.depth>=piece.thickness)
    return {operation:null,error:"Defina profundidade positiva menor que a espessura; furações passantes exigem conferência específica."};
  if (options.face!=="TOP"&&options.face!=="BOTTOM") return {operation:null,error:"Selecione uma face válida."};
  const isHole=kind==="hole";
  if (!valid(options.diameter)||options.diameter<=0 || !valid(options.length) || options.length<=0 ||
      !valid(options.slotWidth)||options.slotWidth<=0) return {operation:null,error:"Dimensões ou diâmetro inválidos."};
  const operation:CNCOperation={
    id:createId(),pieceId:piece.id,type:isHole?"HOLE":"SLOT",x:roundMm(at.x),y:roundMm(at.y),
    width:isHole?null:options.length,height:isHole?null:options.slotWidth,
    diameter:isHole?options.diameter:null,depth:options.depth,angle:0,face:options.face,
    tool:null,metadata:{source:"editor-grafico"}
  };
  const error=validateGraphicPlacement(piece,operation);
  return {operation:error?null:operation,error};
}

export function transformGraphicOperations(piece: Piece, ids:readonly string[],
  dx:number,dy:number,duplicate=false,createId:()=>string=()=>crypto.randomUUID()):GraphicResult {
  if (!valid(dx)||!valid(dy)) return {operations:piece.operations,error:"Deslocamento inválido."};
  if (duplicate && Math.abs(dx)+Math.abs(dy)<EPS)
    return {operations:piece.operations,error:"Informe deslocamento X ou Y para evitar duas usinagens idênticas no mesmo local."};
  if (!duplicate && Math.abs(dx)+Math.abs(dy)<EPS)
    return {operations:piece.operations,error:null};
  const selected=new Set(ids);
  if (!selected.size) return {operations:piece.operations,error:"Selecione ao menos uma operação."};
  const source=piece.operations.filter(op=>selected.has(op.id));
  if (source.length!==selected.size) return {operations:piece.operations,error:"A seleção contém operação inexistente."};
  const moved:CNCOperation[]=[];
  for(const op of source){
    const points = importedDxfContourPoints(op);
    if (points.length >= 3) {
      const { minX, minY } = dxfContourBounds(points);
      try {
        const next = editDxfContourOperation(piece, op, { x: minX + dx, y: minY + dy });
        moved.push(duplicate ? { ...next, id: createId(), metadata: { ...next.metadata, duplicatedFrom: op.id } } : next);
      } catch (error) {
        return { operations: piece.operations, error: error instanceof Error ? error.message : "Não foi possível mover o recorte DXF." };
      }
      continue;
    }
    if(!graphicEditable(op)) return {operations:piece.operations,error:"Operação "+op.id+" contém geometria não suportada pela edição gráfica."};
    const next:CNCOperation={
      ...op, id:duplicate?createId():op.id,
      x:roundMm(op.x!+dx),y:roundMm(op.y!+dy),
      metadata:duplicate?{...op.metadata,duplicatedFrom:op.id}:{...op.metadata},
    };
    const error=validateGraphicPlacement(piece,next);
    if(error) return {operations:piece.operations,error:"Operação "+op.id+": "+error};
    moved.push(next);
  }
  if(duplicate) return {operations:[...piece.operations,...moved],error:null};
  const byId=new Map(moved.map(op=>[op.id,op]));
  return {operations:piece.operations.map(op=>byId.get(op.id)??op),error:null};
}

export function marqueeGraphicIds(piece:Piece,a:Point,b:Point):string[]{
  const minX=Math.min(a.x,b.x),maxX=Math.max(a.x,b.x);
  const minY=Math.min(a.y,b.y),maxY=Math.max(a.y,b.y);
  return piece.operations.filter((op) => {
    const anchor = graphicOperationAnchor(op);
    return anchor && anchor.x >= minX - EPS && anchor.x <= maxX + EPS &&
      anchor.y >= minY - EPS && anchor.y <= maxY + EPS;
  }).map(op=>op.id);
}


/** Comandos de alinhamento/distribuição por centros físicos das operações.
 * A primeira operação selecionada é referência para alinhamento; na distribuição,
 * os centros extremos permanecem fixos e as intermediárias ficam equidistantes.
 * A alteração é atômica: uma posição inválida cancela todas. */
export type GraphicArrangeMode = "align-x" | "align-y" | "distribute-x" | "distribute-y";
const graphicCenter = (op: CNCOperation): Point => ({
  x: op.x! + (RECTANGLES.has(op.type) ? op.width! / 2 : 0),
  y: op.y! + (RECTANGLES.has(op.type) ? op.height! / 2 : 0),
});
const equalMachining = (a:CNCOperation,b:CNCOperation):boolean =>
  a.type===b.type && a.face===b.face && a.tool===b.tool &&
  Math.abs((a.x??NaN)-(b.x??NaN))<0.0005 &&
  Math.abs((a.y??NaN)-(b.y??NaN))<0.0005 &&
  a.diameter===b.diameter && a.width===b.width && a.height===b.height &&
  a.depth===b.depth && a.angle===b.angle;
const duplicateMachinePosition = (candidate:CNCOperation, others:readonly CNCOperation[]) =>
  others.some(other=>other.id!==candidate.id && equalMachining(candidate,other));

export function arrangeGraphicOperations(
  piece:Piece, ids:readonly string[], mode:GraphicArrangeMode,
):GraphicResult {
  const selected=new Set(ids);
  const source=ids.map(id=>piece.operations.find(op=>op.id===id));
  if (selected.size!==ids.length || !source.length || source.some(op=>!op))
    return {operations:piece.operations,error:"Seleção inválida ou vazia."};
  if (source.some(op=>!graphicEditable(op!)))
    return {operations:piece.operations,error:"Há operação com geometria ou comando importado não editável graficamente."};
  if (mode.startsWith("distribute") && source.length<3)
    return {operations:piece.operations,error:"Selecione ao menos três operações para distribuir."};
  if (mode.startsWith("align") && source.length<2)
    return {operations:piece.operations,error:"Selecione ao menos duas operações para alinhar."};
  const axis: "x" | "y" = mode.endsWith("x") ? "x" : "y";
  const centers=source.map(op=>graphicCenter(op!)[axis]);
  const targets=new Map<string,number>();
  if (mode.startsWith("align")) {
    source.forEach(op=>targets.set(op!.id,centers[0]!));
  } else {
    const ordered=source.map((op,i)=>({op:op!,value:centers[i]!}))
      .sort((a,b)=>a.value-b.value || a.op.id.localeCompare(b.op.id));
    const lo=ordered[0]!.value, hi=ordered[ordered.length-1]!.value;
    if (Math.abs(hi-lo)<EPS)
      return {operations:piece.operations,error:"Os centros extremos coincidem; desloque uma extremidade antes de distribuir."};
    ordered.forEach(({op},i)=>targets.set(op.id,lo+(hi-lo)*i/(ordered.length-1)));
  }
  const updated=piece.operations.map(op=>{
    if (!targets.has(op.id)) return op;
    const shift=roundMm(targets.get(op.id)!-graphicCenter(op)[axis]);
    if (Math.abs(shift)<EPS) return op;
    return {...op,[axis]:roundMm(op[axis]!+shift),metadata:{...op.metadata}};
  });
  const moved=updated.filter((op,i)=>op!==piece.operations[i]);
  for (const op of moved) {
    const error=validateGraphicPlacement(piece,op);
    if (error) return {operations:piece.operations,error:"Operação "+op.id+": "+error};
    if (duplicateMachinePosition(op,updated))
      return {operations:piece.operations,error:"Operações idênticas ficariam sobrepostas na mesma posição."};
  }
  return {operations:moved.length?updated:piece.operations,error:null};
}

/** Gera 1..100 cópias de furo ou rasgo em linha com deslocamento exato,
 * preservando diâmetro, profundidade, face e ferramenta, sem alterar o original. */
export function repeatGraphicOperation(
  piece:Piece, operationId:string, copies:number, stepX:number, stepY:number,
  newId:()=>string=()=>crypto.randomUUID(),
):GraphicResult {
  const source=piece.operations.find(op=>op.id===operationId);
  if (!source || !graphicEditable(source))
    return {operations:piece.operations,error:"Selecione uma operação gráfica simples para repetir."};
  if (!Number.isInteger(copies) || copies<1 || copies>100)
    return {operations:piece.operations,error:"Quantidade de cópias deve ser de 1 a 100."};
  if (!valid(stepX) || !valid(stepY) || Math.abs(stepX)+Math.abs(stepY)<EPS)
    return {operations:piece.operations,error:"Defina um passo X ou Y diferente de zero."};
  const added:CNCOperation[]=[];
  for(let i=1;i<=copies;i++){
    const next:CNCOperation={
      ...source,id:newId(),pieceId:piece.id,
      x:roundMm(source.x!+i*stepX),y:roundMm(source.y!+i*stepY),
      metadata:{...source.metadata,duplicatedFrom:source.id},
    };
    const error=validateGraphicPlacement(piece,next);
    if (error) return {operations:piece.operations,error:"Cópia "+i+": "+error};
    if (duplicateMachinePosition(next,[...piece.operations,...added]))
      return {operations:piece.operations,error:"Cópia "+i+" duplicaria uma usinagem idêntica na mesma posição."};
    added.push(next);
  }
  return {operations:[...piece.operations,...added],error:null};
}


/** Espelha apenas operações geométricas simples nos eixos locais da peça.
 * A origem continua no canto inferior esquerdo. Espelhamento NÃO altera a face,
 * o veio, as fitas ou o contorno físico. Perfis importados especiais são vetados.
 * Uma única transação para todas as operações selecionadas. */
export function mirrorGraphicOperations(
  piece: Piece, ids: readonly string[], axis: "x" | "y", copy = false,
  newId: () => string = () => crypto.randomUUID(),
): GraphicResult {
  if ((axis !== "x" && axis !== "y") || !valid(piece.width) ||
      !valid(piece.height) || piece.width <= 0 || piece.height <= 0)
    return { operations:piece.operations, error:"Eixo ou dimensões da peça inválidos." };
  if (!ids.length || new Set(ids).size !== ids.length)
    return { operations:piece.operations, error:"Selecione operações válidas e sem repetições." };
  const chosen = new Set(ids);
  const source = piece.operations.filter(op => chosen.has(op.id));
  if (source.length !== ids.length)
    return { operations:piece.operations, error:"A seleção contém operação inexistente." };
  if (source.some(op => !graphicEditable(op) ||
      !["HOLE","BLIND_HOLE","THROUGH_HOLE","DRILLING","HINGE","MINIFIX","DOWEL",
        "SLOT","CHANNEL","POCKET"].includes(op.type) ||
      (op.face !== "TOP" && op.face !== "BOTTOM")))
    return { operations:piece.operations, error:"Espelhamento indisponível para perfis importados, contornos, faces indefinidas ou usinagens especiais." };
  const reflected:CNCOperation[] = [];
  for (const op of source) {
    const isRectangle = RECTANGLES.has(op.type);
    const coordinate = axis === "x" ? op.x! : op.y!;
    const span = isRectangle ? (axis === "x" ? op.width! : op.height!) : 0;
    const side = axis === "x" ? piece.width : piece.height;
    const mirrorValue = roundMm(side - coordinate - span);
    const next:CNCOperation = {
      ...op,
      id:copy?newId():op.id,
      ...(axis==="x"?{x:mirrorValue}:{y:mirrorValue}),
      metadata:copy ? {...op.metadata,mirroredFrom:op.id,mirrorAxis:axis} : {...op.metadata},
    };
    const issue=validateGraphicPlacement(piece,next);
    if (issue) return { operations:piece.operations,error:"Operação "+op.id+": "+issue };
    reflected.push(next);
  }
  if (copy) {
    const combined=[...piece.operations,...reflected];
    for (const op of reflected) {
      if (duplicateMachinePosition(op,combined))
        return { operations:piece.operations,error:"O espelhamento geraria duas usinagens idênticas no mesmo ponto." };
    }
    return {operations:combined,error:null};
  }
  const byId=new Map(reflected.map(op=>[op.id,op]));
  const changed=piece.operations.map(op=>{
    const next=byId.get(op.id);
    return next && (next.x!==op.x || next.y!==op.y)? next:op;
  });
  for (let i=0;i<changed.length;i++) {
    const op=changed[i]!;
    if (op!==piece.operations[i] && duplicateMachinePosition(op,changed))
      return { operations:piece.operations,error:"O espelhamento geraria duas usinagens idênticas no mesmo ponto." };
  }
  return {operations:changed.every((op,i)=>op===piece.operations[i])?piece.operations:changed,error:null};
}
