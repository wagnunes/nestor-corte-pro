import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { BrickWall, Eye, EyeOff, Maximize2, ScanLine, X } from "lucide-react";
import { Ambiente3DViewer } from "@/components/cnc/Ambiente3DViewer";
import { PromobPreviewControls, usePromobPreview } from "@/components/cnc/PromobPreviewControls";
import { QrScanner } from "@/components/cnc/QrScanner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { wallIndices } from "@/lib/cnc/promob-3d";
import { doorAndFrontIndices, findPartByCode, sharedPreviewFeatures, type SharedPromobScene } from "@/lib/cnc/shared-scene";
import { functionalPartName } from "@/lib/cnc/functional-part-name";
import { sanitizeCalibrations } from "@/lib/cnc/scene-appearance";

export const Route = createFileRoute("/montagem/$token")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Montagem 3D — Nestor Corte Pro" },
      { name: "description", content: "Aponte a câmera para o QR Code da etiqueta e veja onde a peça vai no móvel." },
      { property: "og:title", content: "Montagem 3D — Nestor Corte Pro" },
      { property: "og:description", content: "Localize cada peça do móvel em 3D pelo QR Code da etiqueta." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: MontagemPage,
});

function MontagemPage() {
  const { token } = Route.useParams();
  return <MontagemScene key={token} token={token} />;
}

function MontagemScene({ token }: { token: string }) {
  const [scene, setScene] = useState<SharedPromobScene | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(-1);
  const [resetKey, setResetKey] = useState(0);
  const [explode, setExplode] = useState(0);
  const [scan, setScan] = useState(false);
  const [msg, setMsg] = useState("");
  const [xray, setXray] = useState(false);
  const [showWalls, setShowWalls] = useState(true);
  const [showFronts, setShowFronts] = useState(true);
  const [scanFocus, setScanFocus] = useState(false);
  const [soloModule, setSoloModule] = useState(false);

  useEffect(() => {
    if (!/^[0-9a-f-]{36}$/i.test(token)) { setError("Link inválido."); return; }
    let current = true;
    supabase.rpc("get_shared_scene", { p_token: token }).then(({ data, error: e }) => {
      if (!current) return;
      const d = data as { name: string; scene: SharedPromobScene } | null;
      if (e || !d) { setError("Ambiente não encontrado ou link expirado."); return; }
      setScene(d.scene); setName(d.name);
    });
    return () => { current = false; };
  }, [token]);

  const parts = scene?.parts ?? [];
  const sel = selected >= 0 ? parts[selected] : null;
  const activeModule = soloModule && sel ? sel.moduleId || "Sem módulo" : "";
  const details = useMemo(() => sharedPreviewFeatures(scene?.previewFeatures), [scene]);
  const preview = usePromobPreview(details, activeModule, explode);
  const walls = useMemo(() => wallIndices(parts), [parts]);
  const fronts = useMemo(() => doorAndFrontIndices(parts), [parts]);
  const viewerHidden = useMemo(() => new Set([
    ...(showWalls ? [] : walls),
    ...(showFronts ? [] : fronts),
  ]), [walls, showWalls, fronts, showFronts]);
  const pickPart = (i: number) => {
    if (i < 0 || parts[i]?.kind !== "parede") {
      preview.clearFocus(); setSelected(i); setScanFocus(false); setSoloModule(false);
    }
  };

  function locate(code: string) {
    const i = findPartByCode(parts, code);
    if (i < 0) { setMsg(`Peça "${code}" não pertence a este ambiente.`); return; }
    if (fronts.includes(i)) setShowFronts(true);
    preview.clearFocus();
    setSelected(i); setScanFocus(true); setSoloModule(false); setMsg("");
  }

  if (error) return <div className="flex min-h-dvh items-center justify-center p-6 text-center text-muted-foreground">{error}</div>;
  if (!scene) return <div className="flex min-h-dvh items-center justify-center text-muted-foreground">Carregando ambiente…</div>;

  return (
    <div className="flex h-dvh min-h-0 flex-col overflow-hidden bg-background text-foreground">
      <header className="grid shrink-0 grid-cols-1 items-center gap-2 border-b border-border px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold">{name}</div>
          <div className="text-xs text-muted-foreground">{parts.length - walls.length} peças</div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" aria-pressed={!showFronts} disabled={!fronts.length}
            title={fronts.length ? `${fronts.length} peça(s) identificada(s) por código frt/ftr ou nome funcional` : "Nenhuma porta ou frente identificada nesta cena"}
            onClick={() => {
              if (showFronts && fronts.includes(selected)) {
                // Não manter uma frente oculta destacada ou um módulo isolado.
                setSelected(-1); setScanFocus(false); setSoloModule(false);
              }
              setShowFronts((v) => !v);
            }}>
            {showFronts ? <EyeOff className="mr-1 h-4 w-4" /> : <Eye className="mr-1 h-4 w-4" />}
            {showFronts ? "Ocultar portas e frentes" : "Mostrar portas e frentes"} ({fronts.length})
          </Button>
          {walls.length > 0 && <Button size="sm" variant="outline" aria-pressed={showWalls} onClick={() => setShowWalls((v) => !v)}>
            <BrickWall className="mr-1 h-4 w-4" />{showWalls ? "Ocultar paredes" : "Paredes"}
          </Button>}
          <Button size="sm" variant={xray ? "default" : "outline"} aria-pressed={xray} onClick={() => setXray((v) => !v)}>
            {xray ? <EyeOff className="mr-1 h-4 w-4" /> : <Eye className="mr-1 h-4 w-4" />}Raio-X
          </Button>
          <Button size="sm" variant="outline" onClick={() => { preview.clearFocus(); setSelected(-1); setScanFocus(false); setSoloModule(false); setResetKey((k) => k + 1); }}>
            <Maximize2 className="mr-1 h-4 w-4" />Tudo
          </Button>
        </div>
      </header>
      <div className="relative min-h-[42dvh] flex-1 sm:min-h-0">
        <Ambiente3DViewer sharedLinkContours sharedLinkGrainOrientation parts={parts} textures={scene.textures}
          calibrations={sanitizeCalibrations(scene.calibrations)} materialNames={scene.materialNames}
          selected={preview.focus ? -1 : selected} hidden={viewerHidden} activeModule={activeModule}
          dimOtherModules={!preview.focus && scanFocus && !soloModule && !!sel} pulseSelected={scanFocus && !preview.focus}
          explode={explode} xray={xray} colorMode="material" resetKey={resetKey} onSelect={pickPart}
          previewFeatures={preview.visibleFeatures} previewFocus={preview.focus} />
        {scan && (
          <div className="absolute left-3 top-3 z-20 w-40 rounded border border-border bg-card p-2 shadow-lg landscape:w-32" aria-label="Leitura contínua de etiquetas">
            <div className="mb-1 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1 text-xs font-semibold">
              Câmera
              <Button size="icon" variant="ghost" className="h-11 w-11 shrink-0" aria-label="Fechar câmera" onClick={() => setScan(false)}><X className="h-5 w-5" /></Button>
            </div>
            <QrScanner onCode={locate} autoStart compact />
          </div>
        )}
      </div>
      <footer className="max-h-[38dvh] shrink-0 space-y-2 overflow-y-auto border-t border-border px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 landscape:max-h-[46dvh]">
        {scanFocus && sel && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Visualização do módulo escaneado">
            <Button size="sm" variant={soloModule ? "default" : "outline"} onClick={() => setSoloModule(true)} aria-pressed={soloModule}>Ver só este módulo</Button>
            <Button size="sm" variant="outline" onClick={() => { setSoloModule(false); setScanFocus(false); }}>Voltar ao conjunto</Button>
          </div>
        )}
        {msg && <p className="text-sm text-destructive">{msg}</p>}
        {sel ? (
          <div className="text-sm">
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <span className="text-base font-bold text-primary">{functionalPartName(sel.description, sel.name) ?? "Função não informada"}</span>
              <span className="text-xs text-muted-foreground">Peça selecionada</span>
            </div>
            <div className="truncate font-semibold">{sel.description || sel.name}</div>
            <div className="break-words text-muted-foreground">
              {[...sel.size].sort((a, b) => b - a).map((x) => Math.round(x * 10) / 10).join(" × ")} mm · {sel.materialName} · Módulo {sel.module}
            </div>
            <div className="text-xs text-muted-foreground">ID {sel.id} · Formato {sel.shape?.kind ?? "retangular"}{sel.shape?.holes?.length ? ` · ${sel.shape.holes.length} recorte(s)` : ""}</div>
            {sel.shapeIssue ? <div className="text-xs text-destructive">{sel.shapeIssue}</div> : null}
          </div>
        ) : <p className="text-sm text-muted-foreground">Toque em Escanear e aponte para a etiqueta da peça.</p>}
        <label className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 text-xs text-muted-foreground">
          Explodir
          <input className="h-8 w-full touch-pan-x" type="range" min={0} max={100} value={explode * 100} onChange={(e) => setExplode(Number(e.target.value) / 100)} />
        </label>
        {details.length > 0 && <PromobPreviewControls preview={preview} paused={explode > 0} onFocus={(feature) => {
          setXray(true); preview.focusFeature(feature);
        }} />}
        {!scan && <Button className="h-12 w-full text-base" onClick={() => { setMsg(""); setScan(true); }}>
          <ScanLine className="mr-2 h-5 w-5" />Escanear etiqueta
        </Button>}
      </footer>
    </div>
  );
}
