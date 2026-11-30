export type Point = { x: number; y: number };
export type Reference = "left" | "center" | "right";
export type Wall = { id: string; a: Point; b: Point; height: number; thickness: number; elevation: number; reference: Reference };
export const distance = (a: Point, b: Point) => Math.hypot(b.x-a.x,b.y-a.y);
export const round = (v: number) => Math.round(v*10)/10;
export function endpoint(a: Point, length: number, angle: number): Point {
  return {x:round(a.x+length*Math.cos(angle*Math.PI/180)),y:round(a.y+length*Math.sin(angle*Math.PI/180))};
}
export function validWall(w: Wall): boolean {
  return typeof w.id === "string" && !!w.id && [w.a.x,w.a.y,w.b.x,w.b.y,w.height,w.thickness,w.elevation].every(Number.isFinite)
    && distance(w.a,w.b)>=1 && w.height>0 && w.thickness>0 && ["left","center","right"].includes(w.reference);
}
export function footprint(w: Wall): Point[] {
  const l=distance(w.a,w.b);
  const n={x:-(w.b.y-w.a.y)/l,y:(w.b.x-w.a.x)/l};
  const low=w.reference==="left"?-w.thickness:w.reference==="right"?0:-w.thickness/2;
  const high=low+w.thickness;
  const p=(a:Point,t:number)=>({x:a.x+n.x*t,y:a.y+n.y*t});
  return [p(w.a,low),p(w.b,low),p(w.b,high),p(w.a,high)];
}
export function snapPoint(p:Point,walls:Wall[],tolerance:number,grid:number):Point {
  let best=p, d=tolerance;
  for(const w of walls) for(const q of [w.a,w.b]){
    const n=distance(p,q); if(n<=d){best=q;d=n;}
  }
  if(best!==p)return {...best};
  for(const w of walls){
    const dx=w.b.x-w.a.x,dy=w.b.y-w.a.y;
    const t=Math.max(0,Math.min(1,((p.x-w.a.x)*dx+(p.y-w.a.y)*dy)/(dx*dx+dy*dy)));
    const q={x:w.a.x+t*dx,y:w.a.y+t*dy},n=distance(p,q);
    if(n<=d){best=q;d=n;}
  }
  return best!==p?{x:round(best.x),y:round(best.y)}:grid>0?{x:Math.round(p.x/grid)*grid,y:Math.round(p.y/grid)*grid}:p;
}
export function insertWall(walls:Wall[],wall:Wall):Wall[]{
  if(!validWall(wall)||walls.some(w=>w.id===wall.id || (distance(w.a,wall.a)<.1&&distance(w.b,wall.b)<.1)||(distance(w.b,wall.a)<.1&&distance(w.a,wall.b)<.1))) throw new Error("Parede inválida ou duplicada.");
  return [...walls,wall];
}
export function editWall(walls:Wall[],next:Wall):Wall[]{
  const old=walls.find(w=>w.id===next.id);
  if(!old||!validWall(next))throw new Error("Dimensões inválidas.");
  const move=(p:Point)=>distance(p,old.a)<.1?next.a:distance(p,old.b)<.1?next.b:p;
  const result=walls.map(w=>w.id===next.id?next:{...w,a:move(w.a),b:move(w.b)});
  return result.reduce(insertWall,[] as Wall[]);
}
export function parseWalls(raw:string):Wall[]{
  const data:unknown=JSON.parse(raw);
  if(!data||typeof data!=="object"||!("version" in data)||data.version!==1||!("walls" in data)||!Array.isArray(data.walls)||data.walls.length>2000)throw new Error("Arquivo de ambiente inválido.");
  return data.walls.reduce((acc:Wall[],w:Wall)=>insertWall(acc,w),[]);
}
