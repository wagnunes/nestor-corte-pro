import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Box, Copy, Eye, EyeOff, Link2, Maximize2, Send, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { ParametricWallEditor } from "@/components/cnc/ParametricWallEditor";
import { PageHeader } from "@/components/cnc/AppShell";
import { Ambiente3DViewer, type ColorMode } from "@/components/cnc/Ambiente3DViewer";
import { Button } from "@/components/ui/button";
import { QrScanner } from "@/components/cnc/QrScanner";
import { useCnc } from "@/lib/cnc/store";
import { useIsMobile } from "@/hooks/use-mobile";
import { promobSceneToPieces, readPromobFile, wallIndices, type Promob3DScene } from "@/lib/cnc/promob-3d";
import type { PromobPreviewFeature } from "@/lib/cnc/promob-preview-features";
import { PromobPreviewControls, usePromobPreview } from "@/components/cnc/PromobPreviewControls";
import { findPartByCode, sharedPreviewFeatures, sharedSceneUrl } from "@/lib/cnc/shared-scene";
import { qrSvg } from "@/lib/cnc/labels";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { fetchNestingTextures } from "@/lib/cnc/material-textures";
import { resolveSceneAppearance, sanitizeCalibration, sanitizeCalibrations, NEUTRAL_CALIBRATION, type SceneMaterialCalibration } from "@/lib/cnc/scene-appearance";
import { materialKey, uploadMaterialTexture, imageAverageColor } from "@/lib/cnc/material-textures";
import { resolveMaterialTexture } from "@/lib/cnc/material-texture-matcher";
import { useAccount } from "@/lib/use-account";
import { formatMillimeters } from "@/lib/cnc/technical-detailing";
import { CalibrationSwatch } from "@/components/cnc/CalibrationSwatch";

const TechnicalDetailingWorkspace = lazy(() => import("@/components/cnc/TechnicalDetailingWorkspace"));

export const Route = createFileRoute("/_authenticated/ambiente-3d")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): { aba?: "construcao" | "detalhamento" } =>
    search["aba"] === "construcao" || search["aba"] === "detalhamento" ? { aba: search["aba"] } : {},
  head: () => ({
    meta: [
      { title: "Ambiente 3D — Nestor Corte Pro" },
      { name: "description", content: "Importe arquivos .promob e veja os móveis montados em 3D, com vista explodida e raio X." },
      { property: "og:title", content: "Ambiente 3D — Nestor Corte Pro" },
      { property: "og:description", content: "Visualização 3D de móveis importados do Promob." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Ambiente3DPage,
});

function Ambiente3DPage() {
  const { aba } = Route.useSearch();
  const navigate = Route.useNavigate();
  const account = useAccount();
  const canDetail = !!account.data && (account.data.isPlatformAdmin || account.data.modules["technical_detailing"] !== false);
  const workspace = aba === "construcao" ? "build" : aba === "detalhamento" ? "detail" : "import";
  const setWorkspace = (next?: "construcao" | "detalhamento") => void navigate({
    search: next ? { aba: next } : {},
    replace: true,
  });
  const { pieces, setPieces, project, setProject, currentProjectId, setEnvironmentConstruction } = useCnc();
  const queryClient = useQueryClient();
  const calibrations = useMemo(() => sanitizeCalibrations(project.settings.textureCalibrations), [project.settings.textureCalibrations]);
  const [calMaterial, setCalMaterial] = useState("");
  const [draft, setDraft] = useState<{ key: string; cal: SceneMaterialCalibration } | null>(null);
  const [showOriginal, setShowOriginal] = useState(false);
  const [texFile, setTexFile] = useState<File | null>(null);
  const [texColor, setTexColor] = useState("#d9d9d9");
  const [texGrain, setTexGrain] = useState<"vertical" | "horizontal" | "none">("vertical");
  const [texBusy, setTexBusy] = useState(false);
  const texInputRef = useRef<HTMLInputElement>(null);
  const [scene, setScene] = useState<Promob3DScene | null>(null);
  const [previewFeatures, setPreviewFeatures] = useState<PromobPreviewFeature[]>([]);
  const originalScene = useRef<Promob3DScene | null>(null);
  const { data: liveCatalog } = useQuery({ queryKey: ["nesting-textures"], queryFn: fetchNestingTextures, staleTime: 45 * 60 * 1000, refetchInterval: 45 * 60 * 1000 });
  useEffect(() => {
    const source = originalScene.current;
    if (!source || !liveCatalog) return;
    let alive = true;
    void resolveSceneAppearance(source, liveCatalog).then((updated) => {
      if (alive && originalScene.current === source) setScene(updated);
    }).catch(() => { /* preserve current scene if a texture fails to refresh */ });
    return () => { alive = false; };
  }, [liveCatalog]);
  const [importedFile, setImportedFile] = useState<File>();
  const fileName = importedFile?.name ?? "";
  const importing = useRef(false);
  const [visitedDetailing, setVisitedDetailing] = useState(workspace === "detail");
  useEffect(() => {
    if (workspace === "detail") setVisitedDetailing(true);
  }, [workspace]);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState(-1);
  const [hidden, setHidden] = useState<Set<number>>(new Set());
  const [activeModule, setActiveModule] = useState("");
  const [explode, setExplode] = useState(0);
  const [xray, setXray] = useState(false);
  // Sombras só no desktop; no celular ficam desligadas para preservar desempenho.
  const isMobile = useIsMobile();
  const [shadows, setShadows] = useState(true);
  const [showWalls, setShowWalls] = useState(true);
  const [colorMode, setColorMode] = useState<ColorMode>("material");
  const [resetKey, setResetKey] = useState(0);
  const [focusKey, setFocusKey] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const [sharing, setSharing] = useState(false);
  const [shareUrl, setShareUrl] = useState("");

  const parts = scene?.parts ?? [];
  const modules = useMemo(() => [...new Set(parts.map((p) => p.moduleId || "Sem módulo"))], [parts]);
  const visible = parts.map((p, i) => ({ p, i })).filter(({ p }) => p.kind !== "parede").filter(({ p }) => !activeModule || (p.moduleId || "Sem módulo") === activeModule);
  const sel = selected >= 0 ? parts[selected] : null;
  const walls = useMemo(() => wallIndices(parts), [parts]);
  const preview = usePromobPreview(previewFeatures, activeModule, explode);
  const viewerHidden = useMemo(() => showWalls ? hidden : new Set([...hidden, ...walls]), [hidden, walls, showWalls]);
  const pickPart = (i: number) => { if (i < 0 || parts[i]?.kind !== "parede") setSelected(i); };
  const materialOptions = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of parts) { const n = p.materialName; if (n) m.set(materialKey(n), n); const e = scene?.materialNames[p.edgeMaterial]; if (e) m.set(materialKey(e), e); }
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));
  }, [parts, scene]);
  const activeCalKey = sel?.materialName ? materialKey(sel.materialName) : calMaterial;
  const savedCal = calibrations[activeCalKey] ?? NEUTRAL_CALIBRATION;
  const pending = !!draft && draft.key === activeCalKey;
  const activeCal = pending ? draft.cal : savedCal;
  const setCal = (next: SceneMaterialCalibration) => { if (activeCalKey) setDraft({ key: activeCalKey, cal: sanitizeCalibration(next) }); };
  useEffect(() => {
    if (draft && draft.key !== activeCalKey) { toast.warning("Ajustes não salvos do material anterior foram descartados."); setDraft(null); }
    setTexFile(null);
  }, [activeCalKey]);
  const viewerCalibrations = useMemo(() => showOriginal ? {} : draft ? { ...calibrations, [draft.key]: draft.cal } : calibrations, [calibrations, draft, showOriginal]);
  const activeMaterialName = materialOptions.find(([k]) => k === activeCalKey)?.[1] ?? sel?.materialName ?? "";
  const sample = useMemo(() => {
    for (const p of parts) {
      if (p.materialName && materialKey(p.materialName) === activeCalKey) return { color: p.color, texture: p.textureKey ? scene?.textures?.[p.textureKey] : undefined };
      const e = scene?.materialNames[p.edgeMaterial];
      if (e && materialKey(e) === activeCalKey) return { color: p.edgeColor, texture: p.edgeTextureKey ? scene?.textures?.[p.edgeTextureKey] : undefined };
    }
    return null;
  }, [parts, scene, activeCalKey]);

  async function chooseTexture(f: File | undefined) {
    if (!f) return;
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { toast.error("Use JPG, PNG ou WEBP"); return; }
    if (f.size > 8 * 1024 * 1024) { toast.error("Imagem acima de 8 MB"); return; }
    setTexFile(f);
    try { setTexColor(await imageAverageColor(f)); } catch { /* mantém cor atual */ }
  }

  async function importTexture() {
    if (!scene || !texFile || !activeMaterialName) return;
    setTexBusy(true);
    try {
      let catalog = await fetchNestingTextures();
      const matched = resolveMaterialTexture(activeMaterialName, catalog);
      if (matched.status === "ambiguous") throw new Error("Há mais de uma textura possível. Associe o material na tela Texturas.");
      const ex = matched.texture ?? undefined;
      if (ex && !window.confirm(`"${ex.name}" já tem textura no catálogo. Substituir?`)) return;
      await uploadMaterialTexture({ name: ex?.name ?? activeMaterialName, file: texFile, colorHex: texColor, grain: texGrain, existingId: ex?.id, existingPath: ex?.texture_path });
      catalog = await fetchNestingTextures();
      const source = originalScene.current ?? scene;
      const prepared: Promob3DScene = { ...source, parts: source.parts.map((p) => materialKey(p.materialName || "") === activeCalKey ? { ...p, appearanceSource: "catalog" as const } : p) };
      originalScene.current = prepared;
      setScene(await resolveSceneAppearance(prepared, catalog));
      void queryClient.invalidateQueries({ queryKey: ["nesting-textures"] });
      setTexFile(null); setShareUrl("");
      toast.success(`Textura de ${activeMaterialName} importada`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível importar a textura.");
    } finally { setTexBusy(false); }
  }
  function saveCalibration(key: string, next: SceneMaterialCalibration | null) {
    if (!key) return;
    const all = { ...calibrations };
    if (next) all[key] = sanitizeCalibration(next); else delete all[key];
    setProject({ ...project, settings: { ...project.settings, textureCalibrations: all } });
  }

  async function onFile(f: File | undefined) {
    if (!f || importing.current) return;
    importing.current = true;
    setBusy(true);
    try {
      const features: PromobPreviewFeature[] = [];
      const imported = await readPromobFile(f, { onPreviewFeature: (feature) => features.push(feature) });
      let catalog: Awaited<ReturnType<typeof fetchNestingTextures>> = [];
      try { catalog = await fetchNestingTextures(); }
      catch { toast.warning("Não foi possível consultar as texturas. Materiais sem referência serão exibidos em tom neutro."); }
      const s = await resolveSceneAppearance(imported, catalog);
      originalScene.current = imported;
      setPreviewFeatures(features);
      preview.clearFocus();
      setScene(s); setImportedFile(f); setSelected(-1); setHidden(new Set()); setActiveModule(""); setExplode(0); setShareUrl("");
      toast.success(`${s.parts.filter((x) => x.kind !== "parede").length} peça(s) lidas de ${f.name}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível ler o arquivo.");
    } finally { importing.current = false; setBusy(false); }
  }

  function sendToBatch() {
    if (!scene) return;
    const novas = promobSceneToPieces(scene, fileName);
    setPieces([...pieces, ...novas], "merge");
    toast.success(`${novas.length} peça(s) enviadas ao lote de corte`);
  }

  async function exportLink() {
    if (!scene) return;
    setSharing(true);
    try {
      const { data, error } = await supabase
        .from("shared_scenes")
        .insert({ name: scene.name || fileName || "Ambiente 3D", scene: { ...scene, calibrations, previewFeatures: sharedPreviewFeatures(previewFeatures) } as unknown as NonNullable<Json> })
        .select("share_token")
        .single();
      if (error) throw new Error(error.message);
      setShareUrl(sharedSceneUrl(data.share_token));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível gerar o link.");
    } finally { setSharing(false); }
  }

  function locate(code: string) {
    const i = findPartByCode(parts, code);
    if (i < 0) { toast.error(`Peça "${code}" não encontrada neste ambiente`); return; }
    const p = parts[i];
    if (!p) return;
    setActiveModule(p.moduleId || "Sem módulo");
    setHidden((h) => { if (!h.has(i)) return h; const n = new Set(h); n.delete(i); return n; });
    setSelected(i); setFocusKey((k) => k + 1);
    toast.success(`${p.description || p.name} — ${p.module}`);
  }

  function toggleHidden(i: number) {
    setHidden((h) => { const n = new Set(h); if (n.has(i)) n.delete(i); else n.add(i); return n; });
  }

  return (
    <div className="environment-page flex h-full flex-col gap-3">
      <nav aria-label="Áreas de Ambiente 3D" className="flex flex-wrap gap-2">
        <Button variant={workspace === "import" ? "default" : "outline"} aria-current={workspace === "import" ? "page" : undefined}
          onClick={() => setWorkspace()}>Importar projeto</Button>
        <Button variant={workspace === "build" ? "default" : "outline"} aria-current={workspace === "build" ? "page" : undefined}
          onClick={() => setWorkspace("construcao")}>Construção de Ambientes</Button>
        <Button variant={workspace === "detail" ? "default" : "outline"} aria-current={workspace === "detail" ? "page" : undefined}
          onClick={() => setWorkspace("detalhamento")}>Detalhamento Técnico</Button>
      </nav>
      <input ref={inputRef} type="file" accept=".promob" className="hidden" onChange={(event) => {
        void onFile(event.currentTarget.files?.[0]); event.currentTarget.value = "";
      }} />
      {workspace === "detail" && !canDetail && <PageHeader title="Detalhamento Técnico"
        description="O Detalhamento Técnico não está disponível no plano da sua empresa." />}
      {canDetail && (visitedDetailing || workspace === "detail") && <div hidden={workspace !== "detail"}>
        <div className="mb-2 flex justify-end">
          <Button variant="outline" onClick={() => inputRef.current?.click()} disabled={busy}>
            <Upload />{busy ? "Lendo…" : importedFile ? "Trocar arquivo .promob" : "Importar .promob"}
          </Button>
        </div>
        <Suspense fallback={<p role="status">Carregando detalhamento técnico…</p>}>
          <TechnicalDetailingWorkspace file={importedFile} active={workspace === "detail"} importing={busy}
            moduleId={activeModule === "Sem módulo" ? "" : activeModule || (sel?.moduleId ?? preview.focus?.feature.moduleId)}
            showWalls={showWalls} />
        </Suspense>
      </div>}
      <div hidden={workspace !== "build"}>{workspace === "build" && <PageHeader title="Construção de Ambientes" description="Editor paramétrico de paredes em milímetros" />}</div>
      <div hidden={workspace !== "build"}>
        <ParametricWallEditor key={currentProjectId ?? project.id} active={workspace === "build"}
          environment={project.environmentConstruction} onChange={setEnvironmentConstruction} importedScene={scene}/>
      </div>
      {workspace === "import" && <>
      <PageHeader
        title="Ambiente 3D"
        description={scene ? `${scene.name} · ${parts.length - walls.length} peças · ${walls.length ? `${walls.length} parede(s) · ` : ""}${modules.length} módulo(s)` : "Importe um arquivo .promob"}
        actions={
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => inputRef.current?.click()} disabled={busy}><Upload className="mr-2 h-4 w-4" />{busy ? "Lendo…" : "Importar .promob"}</Button>
            <Button variant="outline" onClick={exportLink} disabled={!scene || sharing}><Link2 className="mr-2 h-4 w-4" />{sharing ? "Gerando…" : "Exportar link HTTPS"}</Button>
            {canDetail && scene && <Button variant="outline" onClick={() => setWorkspace("detalhamento")}>Gerar pranchas</Button>}
            <Button onClick={sendToBatch} disabled={!scene}><Send className="mr-2 h-4 w-4" />Enviar peças ao lote</Button>
          </div>
        }
      />
      {shareUrl && (
        <div className="flex flex-wrap items-center gap-4 rounded-lg border border-border bg-card p-3">
          <div className="h-32 w-32 shrink-0 rounded bg-background p-1" dangerouslySetInnerHTML={{ __html: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${qrSvg(shareUrl, 0, 0, 100)}</svg>` }} />
          <div className="min-w-0 flex-1 space-y-2 text-sm">
            <div className="font-semibold">Link para o montador</div>
            <p className="text-muted-foreground">Abra no celular, toque em "Escanear etiqueta" e aponte para o QR Code da peça.</p>
            <code className="block truncate rounded bg-muted px-2 py-1 text-xs">{shareUrl}</code>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => navigator.clipboard.writeText(shareUrl).then(() => toast.success("Link copiado"))}><Copy className="mr-1 h-3 w-3" />Copiar</Button>
              <Button size="sm" variant="outline" asChild><a href={`https://wa.me/?text=${encodeURIComponent(shareUrl)}`} target="_blank" rel="noreferrer">WhatsApp</a></Button>
              <Button size="sm" variant="ghost" onClick={() => setShareUrl("")}><X className="mr-1 h-3 w-3" />Fechar</Button>
            </div>
          </div>
        </div>
      )}
      {!scene ? (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); onFile(e.dataTransfer.files[0]); }}
          className="flex min-h-[420px] flex-1 flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed border-border bg-card text-muted-foreground hover:border-primary"
        >
          <Box className="h-12 w-12" />
          <span className="text-base font-medium text-foreground">Arraste o arquivo .promob aqui</span>
          <span className="text-sm">ou clique para escolher</span>
        </button>
      ) : (
        <div className="sticky top-48 grid h-[calc(100dvh-14rem)] min-h-[420px] grid-cols-[260px_1fr_280px] gap-3 overflow-hidden">
          <aside className="flex min-h-0 flex-col gap-3 overflow-y-auto rounded-lg border border-border bg-card p-3">
            <label className="text-xs font-semibold uppercase text-muted-foreground">Localizar pela etiqueta</label>
            <QrScanner onCode={locate} />
            <label className="text-xs font-semibold uppercase text-muted-foreground">Módulo</label>
            <select className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={activeModule} onChange={(e) => { setActiveModule(e.target.value); setSelected(-1); }}>
              <option value="">Todos os módulos</option>
              {modules.map((m) => <option key={m} value={m}>{m === "Sem módulo" ? m : `Módulo ${m}`}</option>)}
            </select>
            <label className="text-xs font-semibold uppercase text-muted-foreground">Vista explodida · {Math.round(explode * 100)}%</label>
            <input type="range" min={0} max={100} value={explode * 100} onChange={(e) => setExplode(Number(e.target.value) / 100)} />
            <div className="grid grid-cols-2 gap-2">
              <Button size="sm" variant={xray ? "default" : "outline"} onClick={() => setXray(!xray)}>Raio X</Button>
              {!isMobile && <Button size="sm" variant={shadows ? "default" : "outline"} onClick={() => setShadows(!shadows)}>{shadows ? "Sombras ligadas" : "Sombras desligadas"}</Button>}
              <Button size="sm" variant={showWalls ? "default" : "outline"} disabled={!walls.length} onClick={() => setShowWalls(!showWalls)}>{walls.length ? (showWalls ? "Ocultar paredes" : "Mostrar paredes") : "Sem paredes"}</Button>
              <Button size="sm" variant="outline" onClick={() => setColorMode(colorMode === "material" ? "piece" : "material")}>{colorMode === "material" ? "Cor por peça" : "Cor material"}</Button>
              <Button size="sm" variant="outline" onClick={() => setResetKey((k) => k + 1)}><Maximize2 className="mr-1 h-3 w-3" />Enquadrar</Button>
              <Button size="sm" variant="outline" onClick={() => setHidden(new Set())} disabled={!hidden.size}>Mostrar tudo</Button>
            </div>
            <div className="text-xs font-semibold uppercase text-muted-foreground">Peças ({visible.length})</div>
            <ul className="min-h-0 flex-1 overflow-auto text-sm">
              {visible.map(({ p, i }) => (
                <li key={i} className={`flex items-center gap-1 rounded px-1 ${i === selected ? "bg-primary/15" : "hover:bg-muted"}`}>
<button type="button" className="min-w-0 flex-1 truncate py-1 text-left" onClick={() => setSelected(i)}>
                    <span className="block truncate font-medium">{p.id}</span>
                    {p.description ? <span className="block truncate text-xs text-muted-foreground">{p.description}</span> : null}
                  </button>
                  <button type="button" aria-label="Ocultar ou mostrar" onClick={() => toggleHidden(i)} className="text-muted-foreground">
                    {hidden.has(i) ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </li>
              ))}
            </ul>
          </aside>
          <div className="relative min-h-0 overflow-hidden rounded-lg border border-border">
            <Ambiente3DViewer parts={parts} textures={scene.textures} calibrations={viewerCalibrations} materialNames={scene.materialNames}
              selected={selected} hidden={viewerHidden} activeModule={activeModule} explode={explode} xray={xray}
              colorMode={colorMode} resetKey={resetKey} focusKey={focusKey} onSelect={pickPart}
              previewFeatures={preview.visibleFeatures} previewFocus={preview.focus} />
            <div className="pointer-events-none absolute bottom-2 left-2 rounded bg-background/80 px-2 py-1 text-xs text-muted-foreground">
              Arrastar: girar · Botão direito/Shift: mover · Roda: zoom · Clique: selecionar
            </div>
          </div>
          <aside className="flex min-h-0 flex-col gap-2 overflow-y-auto rounded-lg border border-border bg-card p-3 text-sm">
            {previewFeatures.length > 0 ? (
              <PromobPreviewControls preview={preview} paused={explode > 0} initiallyOpen onFocus={(feature) => {
                setSelected(-1); setXray(true); preview.focusFeature(feature);
              }} />
            ) : <p className="text-xs text-muted-foreground">O arquivo não trouxe registros de operação ou dobradiças compatíveis com esta prévia.</p>}
            <div className="text-xs font-semibold uppercase text-muted-foreground">Peça selecionada</div>
            {sel ? (
              <>
                <div className="text-base font-semibold">{sel.id}</div>
                {sel.description ? <Info k="Descrição" v={sel.description} /> : null}
                <Info k="Medidas (mm)" v={[...sel.size].sort((a, b) => b - a).map((value) => formatMillimeters(value)).join(" × ")} />
                <Info k="Formato" v={sel.shape?.kind ?? "Retangular"} />
                {sel.shape?.holes?.length ? <Info k="Recortes vazados" v={String(sel.shape.holes.length)} /> : null}
                {sel.shapeIssue ? <p className="text-xs text-destructive">{sel.shapeIssue}</p> : null}
                <Info k="Material" v={sel.materialName} />
                <Info k="Referência visual" v={sel.appearanceSource === "original" ? "Projeto importado" : sel.appearanceSource === "catalog" ? "Catálogo de texturas" : "NÃO INFORMADO"} />
                <Info k="Fita" v={scene.materialNames[sel.edgeMaterial] ?? sel.edgeMaterial} />
                <Info k="Módulo" v={sel.module} />
                <Button size="sm" variant="outline" onClick={() => toggleHidden(selected)}>{hidden.has(selected) ? "Mostrar peça" : "Ocultar peça"}</Button>
              </>
            ) : <p className="text-muted-foreground">Clique numa peça no 3D ou na lista.</p>}
            <div className="mt-2 border-t border-border pt-2 text-xs font-semibold uppercase text-muted-foreground">Calibrar material</div>
            <select className="h-8 rounded border border-input bg-background px-2 text-sm" value={activeCalKey} disabled={!!sel}
              onChange={(e) => { if (draft && !window.confirm("Descartar ajustes não salvos?")) return; setDraft(null); setCalMaterial(e.target.value); }} aria-label="Material para calibrar">
              <option value="">Selecione um material</option>
              {materialOptions.map(([k, n]) => <option key={k} value={k}>{n}{calibrations[k] ? " •" : ""}</option>)}
            </select>
            {sel ? <p className="text-xs text-muted-foreground">Material da peça selecionada. Desmarque a peça para escolher outro.</p> : null}
            {activeCalKey ? (
              <div className="space-y-2">
                <CalSlider label="Brilho" min={0.5} max={1.5} step={0.01} value={activeCal.brightness} onChange={(v) => setCal({ ...activeCal, brightness: v })} />
                <CalSlider label="Contraste" min={0.5} max={1.5} step={0.01} value={activeCal.contrast} onChange={(v) => setCal({ ...activeCal, contrast: v })} />
                <CalSlider label="Saturação" min={0} max={2} step={0.01} value={activeCal.saturation} onChange={(v) => setCal({ ...activeCal, saturation: v })} />
                <CalSlider label="Escala do desenho" min={0.25} max={4} step={0.05} value={activeCal.scale} onChange={(v) => setCal({ ...activeCal, scale: v })} />
                <CalSlider label="Intensidade da textura" min={0} max={1} step={0.01} value={activeCal.textureMix} onChange={(v) => setCal({ ...activeCal, textureMix: v })} />
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs text-muted-foreground" htmlFor="cal-tint">Tonalidade</label>
                  <input id="cal-tint" type="color" value={activeCal.tint} onChange={(e) => setCal({ ...activeCal, tint: e.target.value })} className="h-7 w-12 rounded border border-input bg-background" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Button size="sm" variant={activeCal.rotation === 90 ? "default" : "outline"} onClick={() => setCal({ ...activeCal, rotation: activeCal.rotation === 90 ? 0 : 90 })}>Girar veio 90°</Button>
                  <Button size="sm" variant="outline" onClick={() => setCal(NEUTRAL_CALIBRATION)}>Restaurar padrão</Button>
                </div>
                {sample ? (
                  <div className="grid grid-cols-2 gap-2">
                    <CalibrationSwatch label="Original" color={sample.color} texture={sample.texture} cal={NEUTRAL_CALIBRATION} />
                    <CalibrationSwatch label={pending ? "Calibrado (não salvo)" : "Calibrado"} color={sample.color} texture={sample.texture} cal={activeCal} />
                  </div>
                ) : null}
                <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={showOriginal} onChange={(e) => setShowOriginal(e.target.checked)} />Ver original no 3D</label>
                <div className="grid grid-cols-2 gap-2">
                  <Button size="sm" disabled={!pending} onClick={() => { if (!draft) return; saveCalibration(draft.key, draft.cal); setDraft(null); toast.success("Calibração salva no projeto"); }}>Salvar calibração</Button>
                  <Button size="sm" variant="outline" disabled={!pending} onClick={() => setDraft(null)}>Descartar</Button>
                </div>
                <p className="text-xs text-muted-foreground">Altera só a visualização 3D e o link do montador.</p>
                <div className="space-y-2 border-t border-border pt-2">
                  <input ref={texInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { chooseTexture(e.target.files?.[0]); e.target.value = ""; }} />
                  <Button size="sm" variant="outline" className="w-full" onClick={() => texInputRef.current?.click()} disabled={texBusy}><Upload className="mr-1 h-3 w-3" />Importar textura</Button>
                  {texFile ? (
                    <>
                      <p className="truncate text-xs text-muted-foreground">{texFile.name} → {activeMaterialName}</p>
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs text-muted-foreground" htmlFor="tex-color">Cor média</label>
                        <input id="tex-color" type="color" value={texColor} onChange={(e) => setTexColor(e.target.value)} className="h-7 w-12 rounded border border-input bg-background" />
                      </div>
                      <select className="h-8 w-full rounded border border-input bg-background px-2 text-sm" value={texGrain} onChange={(e) => setTexGrain(e.target.value as typeof texGrain)} aria-label="Direção do veio">
                        <option value="vertical">Veio vertical</option><option value="horizontal">Veio horizontal</option><option value="none">Sem veio</option>
                      </select>
                      <div className="grid grid-cols-2 gap-2">
                        <Button size="sm" onClick={importTexture} disabled={texBusy}>{texBusy ? "Enviando…" : "Enviar"}</Button>
                        <Button size="sm" variant="ghost" onClick={() => setTexFile(null)} disabled={texBusy}>Cancelar</Button>
                      </div>
                    </>
                  ) : null}
                </div>
              </div>
            ) : null}
            {scene.unknownMaterials.length > 0 && (
              <p className="mt-auto text-xs text-muted-foreground">Materiais sem referência visual: {scene.unknownMaterials.length}.</p>
            )}
          </aside>
        </div>
      )}
      </>}
    </div>
  );
}

function Info({ k, v }: { k: string; v: string }) {
  return <div><div className="text-xs text-muted-foreground">{k}</div><div className="break-all font-medium">{v || "NÃO INFORMADO"}</div></div>;
}

function CalSlider({ label, min, max, step, value, onChange }: { label: string; min: number; max: number; step: number; value: number; onChange: (v: number) => void }) {
  return (
    <label className="block">
      <span className="flex justify-between text-xs text-muted-foreground"><span>{label}</span><span>{value.toFixed(2)}</span></span>
      <input type="range" className="w-full" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}
