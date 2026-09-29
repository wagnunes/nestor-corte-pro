/**
 * Leitor de DXF (R12 ASCII) para o visualizador interno.
 * Suporta LINE, LWPOLYLINE, POLYLINE/VERTEX, CIRCLE, ARC e TEXT.
 */
export interface DxfEntity {
  type: "LINE" | "POLYLINE" | "CIRCLE" | "ARC" | "TEXT";
  layer: string;
  points: { x: number; y: number }[];
  closed?: boolean;
  radius?: number;
  startAngle?: number;
  endAngle?: number;
  text?: string;
  height?: number;
}

export interface DxfDocument {
  entities: DxfEntity[];
  layers: string[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

export function parseDxf(content: string): DxfDocument {
  // DXF já usa coordenadas cartesianas Y+ para cima; nenhuma inversão é feita na leitura.
  const lines = content.split(/\r?\n/).map((l) => l.trim());
  const pairs: { code: number; value: string }[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i]);
    if (!Number.isFinite(code)) continue;
    pairs.push({ code, value: lines[i + 1] ?? "" });
  }
  const entities: DxfEntity[] = [];
  let inEntities = false;
  let cur: DxfEntity | null = null;
  let pending: { x?: number; y?: number } = {};
  let awaitingVertex = false;
  let inVertex = false;


  const flushPoint = () => {
    if (cur && pending.x !== undefined && pending.y !== undefined) {
      cur.points.push({ x: pending.x, y: pending.y });
    }
    pending = {};
  };
  const close = () => {
    flushPoint();
    if (cur) entities.push(cur);
    cur = null;
  };

  for (const { code, value } of pairs) {
    if (code === 2 && value === "ENTITIES") {
      inEntities = true;
      continue;
    }
    if (!inEntities) continue;
    if (code === 0) {
      // VERTEX e SEQEND pertencem à POLYLINE aberta: não encerram a entidade
      if (value === "VERTEX") {
        flushPoint();
        inVertex = true;
        awaitingVertex = false;
        continue;
      }
      if (value === "SEQEND") {
        flushPoint();
        inVertex = false;
        close();
        continue;
      }
      if (value === "ENDSEC") {
        close();
        inEntities = false;
        continue;
      }
      close();
      inVertex = false;
      awaitingVertex = false;
      if (value === "LINE") cur = { type: "LINE", layer: "0", points: [] };
      else if (value === "LWPOLYLINE" || value === "POLYLINE") {
        cur = { type: "POLYLINE", layer: "0", points: [] };
        awaitingVertex = value === "POLYLINE";
      }
      else if (value === "CIRCLE") cur = { type: "CIRCLE", layer: "0", points: [] };
      else if (value === "ARC") cur = { type: "ARC", layer: "0", points: [] };
      else if (value === "TEXT") cur = { type: "TEXT", layer: "0", points: [] };
      continue;
    }
    if (!cur) continue;
    switch (code) {
      case 8:
        if (!inVertex) cur.layer = value;
        break;
      case 10:
        flushPoint();
        if (!awaitingVertex) pending.x = Number(value);
        break;
      case 20:
        if (awaitingVertex) break;
        pending.y = Number(value);
        if (cur.type !== "POLYLINE") flushPoint();
        break;
      case 11:
        pending.x = Number(value);
        break;
      case 21:
        pending.y = Number(value);
        flushPoint();
        break;
      case 40:
        if (cur.type === "TEXT") cur.height = Number(value);
        else cur.radius = Number(value);
        break;
      case 50:
        cur.startAngle = Number(value);
        break;
      case 51:
        cur.endAngle = Number(value);
        break;
      case 70:
        // flag de fechamento só vale no cabeçalho da POLYLINE, não nos VERTEX
        if (cur.type === "POLYLINE" && !inVertex) cur.closed = (Number(value) & 1) === 1;
        break;

      case 1:
        cur.text = value;
        break;
      default:
        break;
    }
  }
  close();

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const e of entities) {
    const r = e.radius ?? 0;
    for (const p of e.points) {
      minX = Math.min(minX, p.x - r);
      minY = Math.min(minY, p.y - r);
      maxX = Math.max(maxX, p.x + r);
      maxY = Math.max(maxY, p.y + r);
    }
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 100;
    maxY = 100;
  }
  return {
    entities,
    layers: Array.from(new Set(entities.map((e) => e.layer))).sort(),
    bounds: { minX, minY, maxX, maxY },
  };
}
