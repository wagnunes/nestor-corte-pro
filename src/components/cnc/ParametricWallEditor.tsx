import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ParametricWallPreview } from "./ParametricWallPreview";
import { environmentFromPromob } from "@/lib/cnc/environment-promob";
import { doorSector, furnitureInDoorSwing, type DoorSector } from "@/lib/cnc/door-swing";
import { downloadBlob } from "@/lib/cnc/exporters";
import {
  changeOpening, distance, editWall, endpoint, footprint, insertWall, openingFootprint,
  openingRange, parseEnvironment, round, snapPoint,
  type DoorSwing, type EnvironmentConstruction, type Point, type Reference, type Wall, type WallOpening,
} from "@/lib/cnc/parametric-walls";
import { readPromobFile, type Promob3DScene } from "@/lib/cnc/promob-3d";

const empty: EnvironmentConstruction = { version: 1, walls: [], furniture: [] };
const initial = { length: 4000, height: 2700, thickness: 150, angle: 0, elevation: 0 };
const points = (polygon: Point[]) => polygon.map(({ x, y }) => `${x},${-y}`).join(" ");
const openingName = (kind: WallOpening["kind"]) => kind === "door" ? "Porta" : "Janela";
const wallAngle = ({ a, b }: Wall) => Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;

function DoorArc({ sector, warning }: { sector: DoorSector; warning: boolean }) {
  const { hinge, closed, open, radius } = sector;
  const counterclockwise = (closed.x - hinge.x) * (open.y - hinge.y) - (closed.y - hinge.y) * (open.x - hinge.x) > 0;
  const color = warning ? "#b45309" : "#0369a1";
  return <g pointerEvents="none">
    <path d={`M ${hinge.x} ${-hinge.y} L ${closed.x} ${-closed.y} A ${radius} ${radius} 0 0 ${counterclockwise ? 0 : 1} ${open.x} ${-open.y} Z`}
      fill={color} fillOpacity=".13" stroke={color} strokeDasharray="4 3" vectorEffect="non-scaling-stroke"/>
    <line x1={hinge.x} y1={-hinge.y} x2={open.x} y2={-open.y}
      stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke"/>
  </g>;
}

export function ParametricWallEditor({ active, environment, onChange, importedScene }: {
  active: boolean;
  environment: EnvironmentConstruction | undefined;
  onChange: (next: EnvironmentConstruction) => void;
  importedScene: Promob3DScene | null;
}) {
  const drawing = environment ?? empty;
  const { walls } = drawing;
  const [past, setPast] = useState<EnvironmentConstruction[]>([]);
  const [future, setFuture] = useState<EnvironmentConstruction[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [anchor, setAnchor] = useState<Point | null>(null);
  const [hover, setHover] = useState<Point | null>(null);
  const [mode, setMode] = useState<"draw" | "select">("draw");
  const [view, setView] = useState<"2d" | "3d" | "both">("2d");
  const [ortho, setOrtho] = useState(true);
  const [snap, setSnap] = useState(true);
  const [showFurniture, setShowFurniture] = useState(true);
  const [reference, setReference] = useState<Reference>("left");
  const [fields, setFields] = useState(initial);
  const [opening, setOpening] = useState<WallOpening | null>(null);
  const [status, setStatus] = useState("");
  const [zoom, setZoom] = useState(1);
  const [center, setCenter] = useState<Point>({ x: 2000, y: 1500 });
  const [fitRequest, setFitRequest] = useState(0);
  const [reading, setReading] = useState(false);
  const svg = useRef<SVGSVGElement>(null);
  const jsonInput = useRef<HTMLInputElement>(null);
  const promobInput = useRef<HTMLInputElement>(null);
  const pendingRead = useRef<AbortController | null>(null);
  useEffect(() => () => pendingRead.current?.abort(), []);
  useEffect(() => { fit(); }, []);

  const wall = walls.find((item) => item.id === selected);
  const furniture = showFurniture ? drawing.furniture : empty.furniture;
  const draftSector = useMemo(() => wall && opening ? doorSector(wall, opening) : null, [wall, opening]);
  const obstacles = useMemo(() => draftSector ? furnitureInDoorSwing(draftSector, drawing.furniture) : [],
    [draftSector, drawing.furniture]);
  const doors = useMemo(() => walls.flatMap((item) => (item.openings ?? []).flatMap((aperture) => {
    if (item.id === selected && aperture.id === opening?.id) return [];
    const sector = doorSector(item, aperture);
    return sector ? [{ key: `${item.id}:${aperture.id}`, sector, obstacles: furnitureInDoorSwing(sector, drawing.furniture) }] : [];
  })), [walls, selected, opening?.id, drawing.furniture]);
  const obstacleIds = new Set([...obstacles, ...doors.flatMap((door) => door.obstacles)].map(({ id }) => id));
  const doorsWithWarnings = doors.filter((door) => door.obstacles.length).length + Number(obstacles.length > 0);
  const width = 10000 / zoom, height = 7000 / zoom;

  function commit(next: EnvironmentConstruction) {
    setPast((previous) => [...previous.slice(-99), drawing]);
    setFuture([]);
    onChange(next);
  }
  function reset() {
    setAnchor(null); setHover(null); setSelected(null); setOpening(null);
  }
  function run(action: () => void, success: string) {
    try { action(); setStatus(success); }
    catch (error) { setStatus(error instanceof Error ? error.message : "Operação inválida."); }
  }
  function fit(next = drawing) {
    const coordinates = next.walls.flatMap(footprint);
    for (const item of next.walls) for (const aperture of item.openings ?? []) {
      const sector = doorSector(item, aperture);
      if (sector) {
        const { hinge, radius } = sector;
        coordinates.push({ x: hinge.x - radius, y: hinge.y - radius }, { x: hinge.x + radius, y: hinge.y + radius });
      }
    }
    if (showFurniture) for (const ref of next.furniture) {
      coordinates.push({ x: ref.min[0], y: ref.min[1] }, { x: ref.max[0], y: ref.max[1] });
    }
    if (coordinates.length) {
      const xs = coordinates.map(({ x }) => x), ys = coordinates.map(({ y }) => y);
      const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
      setCenter({ x: (minX + maxX) / 2, y: (minY + maxY) / 2 });
      setZoom(Math.min(5, 8500 / Math.max(1, maxX - minX), 6000 / Math.max(1, maxY - minY)));
    } else {
      setCenter({ x: 2000, y: 1500 });
      setZoom(1);
    }
    setFitRequest((value) => value + 1);
  }
  function pick(item: Wall, aperture: WallOpening | null = null) {
    setMode("select");
    setAnchor(null);
    setSelected(item.id);
    setOpening(aperture);
    setFields({ length: round(distance(item.a, item.b)), height: item.height, thickness: item.thickness,
      elevation: item.elevation, angle: round(wallAngle(item)) });
    setReference(item.reference);
  }
  function locate(event: PointerEvent<SVGSVGElement>) {
    const matrix = svg.current?.getScreenCTM();
    if (!matrix) return null;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const position = { x: point.x, y: -point.y };
    if (anchor && ortho) {
      if (Math.abs(position.x - anchor.x) > Math.abs(position.y - anchor.y)) position.y = anchor.y;
      else position.x = anchor.x;
    }
    if (!snap) return position;
    const candidate = snapPoint(position, walls, 12 / Math.max(.0001, Math.abs(matrix.a)), 10);
    return !anchor || !ortho || candidate.x === anchor.x || candidate.y === anchor.y ? candidate : position;
  }
  function create(a: Point, b: Point): Wall {
    return { id: crypto.randomUUID(), a, b, height: fields.height, thickness: fields.thickness, elevation: fields.elevation, reference };
  }
  function applyDimensions() {
    run(() => {
      if (!Number.isFinite(fields.length) || fields.length < 1 || !Number.isFinite(fields.angle))
        throw new Error("Informe comprimento e ângulo válidos.");
      const a = wall?.a ?? anchor ?? { x: 0, y: 0 };
      const b = wall && fields.length === round(distance(wall.a, wall.b)) && fields.angle === round(wallAngle(wall))
        ? wall.b : endpoint(a, fields.length, fields.angle);
      if (wall) {
        const next = { ...wall, b, height: fields.height, thickness: fields.thickness, elevation: fields.elevation, reference };
        commit({ ...drawing, walls: editWall(walls, next) });
      } else {
        commit({ ...drawing, walls: insertWall(walls, create(a, b)) });
        setAnchor(b);
      }
    }, wall ? "Parede atualizada." : "Parede criada.");
  }
  function replaceDrawing(next: EnvironmentConstruction) {
    commit(next);
    reset();
    fit(next);
  }
  function loadPromob(scene: Promob3DScene) {
    const { environment: next, skipped } = environmentFromPromob(scene);
    if (!next.walls.length) throw new Error("O arquivo não contém paredes retas compatíveis com o construtor.");
    replaceDrawing(next);
    setStatus(`${next.walls.length} parede(s) importada(s).${skipped ? ` ${skipped} parede(s) sem contorno compatível foram omitidas.` : ""}`);
  }
  function shouldReplace() {
    return (!walls.length && !drawing.furniture.length) || window.confirm("Substituir o desenho que está nesta aba?");
  }
  async function readFile(file: File | undefined, format: "json" | "promob") {
    if (!file || pendingRead.current || !shouldReplace()) return;
    const operation = new AbortController();
    pendingRead.current = operation;
    setReading(true);
    try {
      if (format === "promob") {
        const scene = await readPromobFile(file, { allowWallOnly: true });
        if (!operation.signal.aborted) loadPromob(scene);
      } else {
        const next = parseEnvironment(await file.text());
        if (!operation.signal.aborted) { replaceDrawing(next); setStatus("Ambiente aberto."); }
      }
    } catch (error) {
      if (!operation.signal.aborted) setStatus(error instanceof Error ? error.message : "Arquivo inválido.");
    } finally {
      pendingRead.current = null;
      if (!operation.signal.aborted) setReading(false);
    }
  }
  function draftOpening(kind: WallOpening["kind"]) {
    if (!wall) return;
    const { start, end } = openingRange(wall);
    const sill = kind === "door" ? 0 : Math.min(900, wall.height / 3);
    const offset = Math.ceil(start * 10) / 10;
    setOpening({
      id: crypto.randomUUID(), kind, sill, offset,
      width: Math.floor(Math.min(kind === "door" ? 800 : 1200, end - offset)),
      height: Math.floor(Math.min(kind === "door" ? 2100 : 1100, wall.height - sill)),
      ...(kind === "door" && { swing: { hinge: "start", side: "left" } }),
    });
  }
  function saveOpening() {
    if (!wall || !opening) return;
    run(() => {
      const updated = changeOpening(wall, opening);
      commit({ ...drawing, walls: walls.map((item) => item.id === wall.id ? updated : item) });
      setOpening(null);
    }, "Vão aplicado.");
  }

  return (
    <section className="space-y-3 rounded-lg border bg-card p-3" onKeyDown={(event) => { if (event.key === "Escape") reset(); }}>
      <fieldset disabled={reading} className="min-w-0 space-y-3">
        <div className="flex flex-wrap gap-2">
          <Button variant={mode === "draw" ? "default" : "outline"} onClick={() => { reset(); setMode("draw"); }}>Construir parede</Button>
          <Button variant={mode === "select" ? "default" : "outline"} onClick={() => { reset(); setMode("select"); }}>Selecionar</Button>
          <Button variant="outline" disabled={!anchor} onClick={reset}>Finalizar sequência</Button>
          <Button variant="outline" disabled={!past.length} onClick={() => {
            setFuture((next) => [drawing, ...next]); onChange(past.at(-1)!); setPast((previous) => previous.slice(0, -1)); reset();
          }}>Desfazer</Button>
          <Button variant="outline" disabled={!future.length} onClick={() => {
            setPast((previous) => [...previous, drawing]); onChange(future[0]!); setFuture((next) => next.slice(1)); reset();
          }}>Refazer</Button>
          <Button variant="outline" disabled={!wall} onClick={() => {
            commit({ ...drawing, walls: walls.filter((item) => item.id !== selected) }); reset(); setStatus("Parede excluída.");
          }}>Excluir parede</Button>
          <Button variant="outline" onClick={() => {
            if (shouldReplace()) { replaceDrawing(empty); setStatus("Novo desenho."); }
          }}>Novo</Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => promobInput.current?.click()}>Importar paredes do .promob</Button>
          {importedScene && <Button variant="outline" onClick={() => {
            if (shouldReplace()) {
              try { loadPromob(importedScene); }
              catch (error) { setStatus(error instanceof Error ? error.message : "Falha ao importar paredes."); }
            }
          }}>Usar o projeto importado</Button>}
          <Button variant="outline" onClick={() => jsonInput.current?.click()}>Abrir arquivo de ambiente</Button>
          <Button variant="outline" onClick={() => downloadBlob(JSON.stringify(drawing, null, 2), "ambiente.nestor.json", "application/json")}>Baixar desenho</Button>
          <input ref={jsonInput} type="file" accept=".json" className="hidden" onChange={(event) => {
            const file = event.target.files?.[0]; event.target.value = ""; void readFile(file, "json");
          }}/>
          <input ref={promobInput} type="file" accept=".promob" className="hidden" onChange={(event) => {
            const file = event.target.files?.[0]; event.target.value = ""; void readFile(file, "promob");
          }}/>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(["2d", "3d", "both"] as const).map((value) => <Button key={value} size="sm"
            variant={view === value ? "default" : "outline"} onClick={() => setView(value)}>
            {value === "both" ? "Dividido" : value.toUpperCase()}
          </Button>)}
          <Button size="sm" variant={ortho ? "default" : "outline"} aria-pressed={ortho} onClick={() => setOrtho(!ortho)}>Orto 90°</Button>
          <Button size="sm" variant={snap ? "default" : "outline"} aria-pressed={snap} onClick={() => setSnap(!snap)}>Snap</Button>
          <Button size="sm" variant="outline" aria-label="Ampliar planta" onClick={() => setZoom((z) => Math.min(10, z * 1.25))}>+</Button>
          <Button size="sm" variant="outline" aria-label="Reduzir planta" onClick={() => setZoom((z) => Math.max(.05, z / 1.25))}>−</Button>
          <Button size="sm" variant="outline" onClick={() => fit()}>Enquadrar</Button>
          {!!drawing.furniture.length && <Button size="sm" variant={showFurniture ? "default" : "outline"}
            aria-pressed={showFurniture} onClick={() => setShowFurniture(!showFurniture)}>Volumes dos móveis</Button>}
        </div>
        <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_275px]">
          <div className={view === "both" ? "grid min-w-0 gap-2 lg:grid-cols-2" : "min-w-0"}>
            {view !== "3d" && (
              <svg ref={svg} tabIndex={0} aria-label="Planta de paredes" className="h-[520px] w-full touch-none rounded border bg-slate-100"
                viewBox={[center.x - width / 2, -center.y - height / 2, width, height].join(" ")}
                onPointerMove={(event) => setHover(locate(event))}
                onPointerDown={(event) => {
                  if (reading || event.button !== 0 || mode !== "draw") return;
                  const position = locate(event);
                  if (!position) return;
                  if (!anchor) { setAnchor(position); return; }
                  run(() => {
                    commit({ ...drawing, walls: insertWall(walls, create(anchor, position)) }); setAnchor(position);
                  }, "Parede criada.");
                }}>
                <defs><pattern id="wall-grid" width="100" height="100" patternUnits="userSpaceOnUse">
                  <path d="M100 0 H0 V100" fill="none" stroke="#cbd5e1" strokeWidth="1" vectorEffect="non-scaling-stroke"/>
                </pattern></defs>
                <rect x={center.x - width / 2} y={-center.y - height / 2} width={width} height={height} fill="url(#wall-grid)"/>
                {furniture.map((ref) => <rect key={ref.id} x={ref.min[0]} y={-ref.max[1]}
                  width={ref.max[0] - ref.min[0]} height={ref.max[1] - ref.min[1]}
                  fill={obstacleIds.has(ref.id) ? "#f59e0b" : "#94a3b8"} fillOpacity=".28"
                  stroke={obstacleIds.has(ref.id) ? "#b45309" : "#64748b"} strokeDasharray="5 3" vectorEffect="non-scaling-stroke"
                  pointerEvents="none"><title>{ref.name}</title></rect>)}
                {walls.map((item) => <g key={item.id}>
                  <polygon points={points(footprint(item))} fill={item.id === selected ? "#60a5fa" : "#64748b"}
                    onPointerDown={(event) => { if (!reading && mode === "select") { event.stopPropagation(); pick(item); } }}/>
                  {item.openings?.map((aperture) => <polygon key={aperture.id} points={points(openingFootprint(item, aperture))}
                    fill={aperture.kind === "door" ? "#f1f5f9" : "#bae6fd"} stroke={opening?.id === aperture.id ? "#1d4ed8" : "#0369a1"}
                    vectorEffect="non-scaling-stroke" onPointerDown={(event) => {
                      if (!reading && mode === "select") { event.stopPropagation(); pick(item, aperture); }
                    }}><title>{openingName(aperture.kind)} · {aperture.width} mm</title></polygon>)}
                  <text x={(item.a.x + item.b.x) / 2} y={-(item.a.y + item.b.y) / 2 - 120 / zoom} fontSize={140 / zoom}
                    textAnchor="middle" fill="#172554" pointerEvents="none">{round(distance(item.a, item.b))} mm</text>
                </g>)}
                {doors.map((door) => <DoorArc key={door.key} sector={door.sector} warning={door.obstacles.length > 0}/>)}
                {draftSector && <DoorArc sector={draftSector} warning={obstacles.length > 0}/>}
                {anchor && hover && <line x1={anchor.x} y1={-anchor.y} x2={hover.x} y2={-hover.y}
                  stroke="#2563eb" strokeWidth="2" strokeDasharray="6 4" vectorEffect="non-scaling-stroke"/>}
              </svg>
            )}
            {active && view !== "2d" && <ParametricWallPreview walls={walls} furniture={furniture} selected={selected} fitRequest={fitRequest}/>}
          </div>
          <aside className="space-y-3">
            <h3 className="font-semibold">Propriedades da parede</h3>
            {([["length", "Comprimento (mm)"], ["height", "Altura (mm)"], ["thickness", "Espessura (mm)"],
              ["angle", "Ângulo (°)"], ["elevation", "Elevação (mm)"]] as const).map(([key, label]) => (
              <label key={key} className="block text-sm">{label}
                <Input type="number" step=".1" value={Number.isNaN(fields[key]) ? "" : fields[key]}
                  onChange={(event) => setFields((previous) => ({ ...previous, [key]: event.target.valueAsNumber }))}/>
              </label>
            ))}
            <label className="block text-sm">Face de referência
              <select className="block w-full rounded border bg-background p-2" value={reference}
                onChange={(event) => setReference(event.target.value as Reference)}>
                <option value="left">Esquerda</option><option value="center">Eixo central</option><option value="right">Direita</option>
              </select>
            </label>
            <Button className="w-full" onClick={applyDimensions}>{wall ? "Aplicar edição" : "Construir por medidas"}</Button>
            {wall && (
              <div className="space-y-2 border-t pt-3">
                <h3 className="font-semibold">Portas e janelas</h3>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => draftOpening("door")}>+ Porta</Button>
                  <Button size="sm" variant="outline" onClick={() => draftOpening("window")}>+ Janela</Button>
                </div>
                <div className="max-h-40 overflow-auto">
                  {wall.openings?.map((item) => <button key={item.id} type="button" aria-pressed={opening?.id === item.id}
                    className="block w-full rounded p-1 text-left text-sm hover:bg-muted"
                    onClick={() => setOpening(item)}>{openingName(item.kind)} · {item.width} × {item.height} mm</button>)}
                </div>
                {opening && <div className="space-y-2 rounded border p-2" aria-label={`Medidas de ${openingName(opening.kind).toLowerCase()}`}>
                  {([["offset", "Distância desde o início (mm)"], ["width", "Largura do vão (mm)"], ["height", "Altura do vão (mm)"],
                    ...(opening.kind === "window" ? [["sill", "Peitoril (mm)"] as const] : [])] as const).map(([key, label]) =>
                    <label key={key} className="block text-sm">{label}
                      <Input type="number" min={0} step=".1" value={Number.isNaN(opening[key]) ? "" : opening[key]}
                        onChange={(event) => { const value = event.target.valueAsNumber; setOpening({ ...opening, [key]: value }); }}/>
                    </label>
                  )}
                  {opening.kind === "door" && <>
                    <label className="block text-sm">Abertura da porta
                      <select className="block w-full rounded border bg-background p-2" value={opening.swing ? "swing" : "none"}
                        onChange={(event) => {
                          const { swing, ...aperture } = opening;
                          setOpening(event.target.value === "swing" ? { ...aperture, swing: swing ?? { hinge: "start", side: "left" } } : aperture);
                        }}>
                        <option value="none">Só o vão</option><option value="swing">Giro de 90°</option>
                      </select>
                    </label>
                    {opening.swing && <div className="space-y-2">
                      <label className="block text-sm">Dobradiça
                        <select className="block w-full rounded border bg-background p-2" value={opening.swing.hinge}
                          onChange={(event) => setOpening({ ...opening, swing: { ...opening.swing!, hinge: event.target.value as DoorSwing["hinge"] } })}>
                          <option value="start">Início do vão</option><option value="end">Fim do vão</option>
                        </select>
                      </label>
                      <label className="block text-sm">Abre para o lado
                        <select className="block w-full rounded border bg-background p-2" value={opening.swing.side}
                          onChange={(event) => setOpening({ ...opening, swing: { ...opening.swing!, side: event.target.value as DoorSwing["side"] } })}>
                          <option value="left">Esquerdo da parede</option><option value="right">Direito da parede</option>
                        </select>
                      </label>
                      <p className="text-xs text-muted-foreground">Os lados seguem o sentido do início ao fim da parede.</p>
                      <div role="status" aria-live="polite" className={obstacles.length ? "text-sm text-warning" : "text-xs text-muted-foreground"}>
                        {obstacles.length ? `Possível interferência no giro: ${obstacles.map(({ name }) => name).join(", ")}.`
                          : draftSector && drawing.furniture.length > 0 ? "Nenhum volume de referência intercepta o giro." : ""}
                      </div>
                    </div>}
                  </>}
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={saveOpening}>Aplicar vão</Button>
                    <Button size="sm" variant="outline" onClick={() => setOpening(null)}>Cancelar</Button>
                    {wall.openings?.some((item) => item.id === opening.id) && <Button size="sm" variant="outline" onClick={() => {
                      const updated = { ...wall, openings: wall.openings!.filter((item) => item.id !== opening.id) };
                      commit({ ...drawing, walls: walls.map((item) => item.id === wall.id ? updated : item) });
                      setOpening(null); setStatus("Vão removido.");
                    }}>Remover vão</Button>}
                  </div>
                </div>}
              </div>
            )}
            <div className="max-h-48 overflow-auto">{walls.map((item, i) => <button key={item.id} type="button"
              aria-pressed={item.id === selected} className={`block w-full rounded p-1 text-left text-sm ${item.id === selected ? "bg-primary/20" : "hover:bg-muted"}`}
              onClick={() => pick(item)}>Parede {i + 1} · {round(distance(item.a, item.b))} mm</button>)}</div>
          </aside>
        </div>
      </fieldset>
      <p role="status" className="text-sm text-muted-foreground">{reading ? "Lendo arquivo…" : status || `${walls.length} parede(s)`}</p>
      {doorsWithWarnings > 0 && <p className="text-sm text-warning">
        {doorsWithWarnings === 1 ? "1 porta tem possível interferência no giro." : `${doorsWithWarnings} portas têm possível interferência no giro.`}
      </p>}
      <p className="text-xs text-muted-foreground">Use Salvar na barra do projeto para guardar o desenho e os volumes de referência.</p>
    </section>
  );
}
