import { useEffect, useRef, useState } from "react";
import type { PointerEvent } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Button } from "@/components/ui/button";
import { distance, endpoint, footprint, snapPoint, insertWall, editWall, parseWalls, type Point, type Wall, type Reference } from "@/lib/cnc/parametric-walls";

function Preview({walls,selected}:{walls:Wall[];selected:string|null}){
  const host=useRef<HTMLDivElement>(null);
  const [error,setError]=useState(false);
  useEffect(()=>{
    const el=host.current;if(!el)return;
    let renderer:THREE.WebGLRenderer;
    try{renderer=new THREE.WebGLRenderer({antialias:true});}catch{setError(true);return;}
    const scene=new THREE.Scene();scene.background=new THREE.Color(0xe7edf3);
    const camera=new THREE.PerspectiveCamera(45,1,1,1000000);
    const group=new THREE.Group();scene.add(group);
    for(const w of walls){
      const shape=new THREE.Shape();
      footprint(w).forEach((p,i)=>i?shape.lineTo(p.x,p.y):shape.moveTo(p.x,p.y));shape.closePath();
      const geometry=new THREE.ExtrudeGeometry(shape,{depth:w.height,bevelEnabled:false});
      geometry.rotateX(-Math.PI/2);
      const mesh=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color:w.id===selected?0x5599ee:0xd4d6d8}));
      mesh.position.y=w.elevation;group.add(mesh);
    }
    const bounds=new THREE.Box3().setFromObject(group),center=new THREE.Vector3();
    if(!bounds.isEmpty())bounds.getCenter(center);
    const size=bounds.isEmpty()?5000:Math.max(2000,bounds.getSize(new THREE.Vector3()).length());
    camera.position.copy(center).add(new THREE.Vector3(size,size*.8,size));
    scene.add(new THREE.HemisphereLight(0xffffff,0x687587,2));
    const light=new THREE.DirectionalLight(0xffffff,2);light.position.set(3000,6000,4000);scene.add(light);
    const grid=new THREE.GridHelper(size*2,20);grid.position.set(center.x,0,center.z);scene.add(grid);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio,2));el.appendChild(renderer.domElement);
    const controls=new OrbitControls(camera,renderer.domElement);controls.target.copy(center);controls.update();
    const render=()=>renderer.render(scene,camera);
    const resize=()=>{camera.aspect=Math.max(1,el.clientWidth)/Math.max(1,el.clientHeight);camera.updateProjectionMatrix();renderer.setSize(el.clientWidth,el.clientHeight);render();};
    const ro=new ResizeObserver(resize);ro.observe(el);controls.addEventListener("change",render);resize();
    return()=>{ro.disconnect();controls.dispose();group.children.forEach(o=>{const m=o as THREE.Mesh;m.geometry.dispose();(m.material as THREE.Material).dispose();});grid.geometry.dispose();(grid.material as THREE.Material).dispose();renderer.dispose();renderer.domElement.remove();};
  },[walls,selected]);
  return <div ref={host} className="relative h-[520px] min-w-0 overflow-hidden rounded border">{error&&<p className="p-4">WebGL indisponível. Use a planta 2D.</p>}</div>;
}
const initial={length:4000,height:2700,thickness:150,angle:0,elevation:0};
export function ParametricWallEditor(){
  const [walls,setWalls]=useState<Wall[]>([]),[past,setPast]=useState<Wall[][]>([]),[future,setFuture]=useState<Wall[][]>([]);
  const [selected,setSelected]=useState<string|null>(null),[anchor,setAnchor]=useState<Point|null>(null),[hover,setHover]=useState<Point|null>(null);
  const [mode,setMode]=useState<"draw"|"select">("draw"),[view,setView]=useState<"2d"|"3d"|"both">("2d");
  const [ortho,setOrtho]=useState(true),[snap,setSnap]=useState(true),[reference,setReference]=useState<Reference>("left");
  const [fields,setFields]=useState(initial),[status,setStatus]=useState("Clique para iniciar uma parede."),[zoom,setZoom]=useState(1),[center,setCenter]=useState<Point>({x:2000,y:1500});
  const svg=useRef<SVGSVGElement>(null),file=useRef<HTMLInputElement>(null);
  const width=10000/zoom,height=7000/zoom;
  const commit=(next:Wall[])=>{setPast(p=>[...p.slice(-99),walls]);setFuture([]);setWalls(next);};
  const reset=()=>{setAnchor(null);setHover(null);setSelected(null);};
  const run=(fn:()=>void)=>{try{fn();setStatus("Operação concluída.");}catch(e){setStatus(e instanceof Error?e.message:"Operação inválida.");}};
  const create=(a:Point,b:Point):Wall=>({id:crypto.randomUUID(),a,b,height:fields.height,thickness:fields.thickness,elevation:fields.elevation,reference});
  const pick=(w:Wall)=>{setSelected(w.id);setFields({length:Math.round(distance(w.a,w.b)*10)/10,height:w.height,thickness:w.thickness,elevation:w.elevation,angle:Math.atan2(w.b.y-w.a.y,w.b.x-w.a.x)*180/Math.PI});setReference(w.reference);};
  function locate(e:PointerEvent<SVGSVGElement>){
    const s=svg.current;if(!s)return null;const matrix=s.getScreenCTM();if(!matrix)return null;
    const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());
    let q={x:p.x,y:-p.y};if(anchor&&ortho){if(Math.abs(q.x-anchor.x)>Math.abs(q.y-anchor.y))q.y=anchor.y;else q.x=anchor.x;}
    if(snap){const candidate=snapPoint(q,walls,12/Math.max(.0001,Math.abs(matrix.a)),10);if(!anchor||!ortho||candidate.x===anchor.x||candidate.y===anchor.y)q=candidate;}
    return q;
  }
  function exact(){run(()=>{if(!Number.isFinite(fields.length)||fields.length<1||!Number.isFinite(fields.angle))throw new Error("Informe comprimento e ângulo válidos.");const w=walls.find(w=>w.id===selected);const a=w?.a??anchor??{x:0,y:0};const b=endpoint(a,fields.length,fields.angle);if(w){commit(editWall(walls,{...create(a,b),id:w.id}));}else{commit(insertWall(walls,create(a,b)));setAnchor(b);}});}
  function fit(){if(!walls.length){setCenter({x:2000,y:1500});setZoom(1);return;}const pts=walls.flatMap(footprint),xs=pts.map(p=>p.x),ys=pts.map(p=>p.y);const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);setCenter({x:(minX+maxX)/2,y:(minY+maxY)/2});setZoom(Math.min(5,8500/Math.max(1,maxX-minX),6000/Math.max(1,maxY-minY)));}
  const points=(ps:Point[])=>ps.map(p=>p.x+","+(-p.y)).join(" ");
  return <section className="space-y-3 rounded-lg border bg-card p-3" onKeyDown={e=>{if(e.key==="Escape")reset();}}>
    <div className="flex flex-wrap items-center gap-2">
      <Button variant={mode==="draw"?"default":"outline"} onClick={()=>{reset();setMode("draw");}}>Construir parede</Button>
      <Button variant={mode==="select"?"default":"outline"} onClick={()=>{reset();setMode("select");}}>Selecionar</Button>
      <Button variant="outline" onClick={reset}>Finalizar sequência</Button>
      <Button variant="outline" disabled={!past.length} onClick={()=>{setFuture(f=>[walls,...f]);setWalls(past[past.length-1]);setPast(p=>p.slice(0,-1));reset();}}>Desfazer</Button>
      <Button variant="outline" disabled={!future.length} onClick={()=>{setPast(p=>[...p,walls]);setWalls(future[0]);setFuture(f=>f.slice(1));reset();}}>Refazer</Button>
      <Button variant="outline" disabled={!selected} onClick={()=>{commit(walls.filter(w=>w.id!==selected));reset();}}>Excluir</Button>
      <Button variant="outline" onClick={()=>{if(window.confirm("Limpar todas as paredes?")){commit([]);reset();}}}>Novo</Button>
      <Button variant="outline" onClick={()=>{const a=document.createElement("a"),url=URL.createObjectURL(new Blob([JSON.stringify({version:1,walls},null,2)],{type:"application/json"}));a.href=url;a.download="ambiente.nestor.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}}>Salvar ambiente</Button>
      <Button variant="outline" onClick={()=>file.current?.click()}>Abrir ambiente</Button>
      <input ref={file} type="file" accept=".json" className="hidden" onChange={async e=>{const f=e.target.files?.[0];e.target.value="";if(!f)return;try{commit(parseWalls(await f.text()));reset();setStatus("Ambiente aberto.");}catch{setStatus("Arquivo inválido.");}}}/>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      {(["2d","3d","both"] as const).map(v=><Button key={v} size="sm" variant={view===v?"default":"outline"} onClick={()=>setView(v)}>{v==="both"?"Dividido":v.toUpperCase()}</Button>)}
      <Button size="sm" variant={ortho?"default":"outline"} onClick={()=>setOrtho(!ortho)}>Orto 90°</Button>
      <Button size="sm" variant={snap?"default":"outline"} onClick={()=>setSnap(!snap)}>Snap</Button>
      <Button size="sm" variant="outline" onClick={()=>setZoom(z=>Math.min(10,z*1.25))}>+</Button>
      <Button size="sm" variant="outline" onClick={()=>setZoom(z=>Math.max(.05,z/1.25))}>−</Button>
      <Button size="sm" variant="outline" onClick={fit}>Enquadrar</Button>
      <span className="text-xs text-muted-foreground">{walls.length} parede(s) · mm</span>
    </div>
    <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_230px]">
      <div className={view==="both"?"grid min-w-0 gap-2 lg:grid-cols-2":"min-w-0"}>
        {view!=="3d"&&<svg ref={svg} tabIndex={0} aria-label="Planta de paredes" className="h-[520px] w-full touch-none rounded border bg-slate-100" viewBox={[(center.x-width/2),(-center.y-height/2),width,height].join(" ")} onPointerMove={e=>setHover(locate(e))} onPointerDown={e=>{if(e.button!==0||mode!=="draw")return;const p=locate(e);if(!p)return;if(!anchor){setAnchor(p);return;}run(()=>{commit(insertWall(walls,create(anchor,p)));setAnchor(p);});}}>
          <defs><pattern id="wall-grid" width="100" height="100" patternUnits="userSpaceOnUse"><path d="M100 0 H0 V100" fill="none" stroke="#cbd5e1" strokeWidth="1" vectorEffect="non-scaling-stroke"/></pattern></defs>
          <rect x={center.x-width/2} y={-center.y-height/2} width={width} height={height} fill="url(#wall-grid)"/>
          {walls.map(w=><g key={w.id}><polygon points={points(footprint(w))} fill={w.id===selected?"#60a5fa":"#64748b"} onPointerDown={e=>{if(mode==="select"){e.stopPropagation();pick(w);}}}/><text x={(w.a.x+w.b.x)/2} y={-(w.a.y+w.b.y)/2-120/zoom} fontSize={140/zoom} textAnchor="middle" fill="#172554" pointerEvents="none">{Math.round(distance(w.a,w.b)*10)/10} mm</text></g>)}
          {anchor&&hover&&<line x1={anchor.x} y1={-anchor.y} x2={hover.x} y2={-hover.y} stroke="#2563eb" strokeWidth="2" strokeDasharray="6 4" vectorEffect="non-scaling-stroke"/>}
        </svg>}
        {view!=="2d"&&<Preview walls={walls} selected={selected}/>}
      </div>
      <aside className="space-y-2"><h3 className="font-semibold">Propriedades da parede</h3>
        {([["length","Comprimento"],["height","Altura"],["thickness","Espessura"],["angle","Ângulo (°)"],["elevation","Elevação"]] as const).map(([k,label])=><label key={k} className="block text-sm">{label}<input className="block w-full rounded border bg-background p-2" type="number" step=".1" value={Number.isNaN(fields[k])?"":fields[k]} onChange={e=>setFields(f=>({...f,[k]:e.target.valueAsNumber}))}/></label>)}
        <label className="block text-sm">Referência<select className="block w-full rounded border bg-background p-2" value={reference} onChange={e=>setReference(e.target.value as Reference)}><option value="left">Face esquerda (interna em sentido anti-horário)</option><option value="center">Eixo central</option><option value="right">Face direita</option></select></label>
        <Button className="w-full" onClick={exact}>{selected?"Aplicar edição":"Construir por medidas"}</Button>
        <div className="max-h-48 overflow-auto">{walls.map((w,i)=><button type="button" key={w.id} className={"block w-full rounded p-1 text-left text-sm "+(w.id===selected?"bg-primary/20":"hover:bg-muted")} onClick={()=>{reset();setMode("select");pick(w);}}>Parede {i+1} · {Math.round(distance(w.a,w.b))} mm</button>)}</div>
      </aside>
    </div>
    <p role="status" className="text-sm text-muted-foreground">{status} · Construção em planta; visualização orbital em 3D.</p>
  </section>;
}
