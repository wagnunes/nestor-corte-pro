import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useRef, useState } from "react";
import { Box, Copy, Eye, EyeOff, Link2, Maximize2, Send, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/cnc/AppShell";
import { Ambiente3DViewer, type ColorMode } from "@/components/cnc/Ambiente3DViewer";
import { Button } from "@/components/ui/button";
import { QrScanner } from "@/components/cnc/QrScanner";
import { useCnc } from "@/lib/cnc/store";
import { promobSceneToPieces, readPromobFile, type Promob3DScene } from "@/lib/cnc/promob-3d";
import { findPartByCode, sharedSceneUrl } from "@/lib/cnc/shared-scene";
import { qrSvg } from "@/lib/cnc/labels";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { fetchNestingTextures } from "@/lib/cnc/material-textures";
import { resolveSceneAppearance, sanitizeCalibration, sanitizeCalibrations, NEUTRAL_CALIBRATION, type SceneMaterialCalibration } from "@/lib/cnc/scene-appearance";
import { materialKey } from "@/lib/cnc/material-textures";

export const Route = createFileRoute("/_authenticated/ambiente-3d")({
  ssr: false,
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
  const { pieces, setPieces, project, setProject } = useCnc();
  const calibrations = useMemo(() => sanitizeCalibrations(project.settings.textureCalibrations), [project.settings.textureCalibrations]);
  const [calMaterial, setCalMaterial] = useState("");
  const [scene, setScene] = useState<Promob3DScene | null>(null);
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState(-1);
  const [hidden, setHidden] = useState<Set<number>>(new Set());
  const [activeModule, setActiveModule] = useState("");
  const [explode, setExplode] = useState(0);
  const [xray, setXray] = useState(false);
  const [colorMode, setColorMode] = useState<ColorMode>("material");
  const [resetKey, setResetKey] = useState(0);
  const [focusKey, setFocusKey] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const [sharing, setSharing] = useState(false);
  const [shareUrl, setShareUrl] = useState("");

  const parts = scene?.parts ?? [];
  const modules = useMemo(() => [...new Set(parts.map((p) => p.moduleId || "Sem módulo"))], [parts]);
  const visible = parts.map((p, i) => ({ p, i })).filter(({ p }) => !activeModule || (p.moduleId || "Sem módulo") === activeModule);
  const sel = selected >= 0 ? parts[selected] : null;
  const materialOptions = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of parts) { const n = p.materialName; if (n) m.set(materialKey(n), n); const e = scene?.materialNames[p.edgeMaterial]; if (e) m.set(materialKey(e), e); }
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));
  }, [parts, scene]);
  const activeCalKey = sel?.materialName ? materialKey(sel.materialName) : calMaterial;
  const activeCal = calibrations[activeCalKey] ?? NEUTRAL_CALIBRATION;
  function saveCalibration(key: string, next: SceneMaterialCalibration | null) {
    if (!key) return;
    const all = { ...calibrations };
    if (next) all[key] = sanitizeCalibration(next); else delete all[key];
    setProject({ ...project, settings: { ...project.settings, textureCalibrations: all } });
  }

  async function onFile(f: File | undefined) {
    if (!f) return;
    setBusy(true);
    try {
      const imported = await readPromobFile(f);
      let catalog: Awaited<ReturnType<typeof fetchNestingTextures>> = [];
      try { catalog = await fetchNestingTextures(); }
      catch { toast.warning("Não foi possível consultar as texturas. Materiais sem referência serão exibidos em tom neutro."); }
      const s = await resolveSceneAppearance(imported, catalog);
      setScene(s); setFileName(f.name); setSelected(-1); setHidden(new Set()); setActiveModule(""); setExplode(0); setShareUrl("");
      toast.success(`${s.parts.length} peça(s) lidas de ${f.name}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível ler o arquivo.");
    } finally { setBusy(false); }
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
        .insert({ name: scene.name || fileName || "Ambiente 3D", scene: { ...scene, calibrations } as unknown as Json })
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
    <div className="flex h-full flex-col gap-3">
      <PageHeader
        title="Ambiente 3D"
        description={scene ? `${scene.name} · ${parts.length} peças · ${modules.length} módulo(s)` : "Importe um arquivo .promob"}
        actions={
          <div className="flex gap-2">
            <input ref={inputRef} type="file" accept=".promob" className="hidden" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
            <Button variant="outline" onClick={() => inputRef.current?.click()} disabled={busy}><Upload className="mr-2 h-4 w-4" />{busy ? "Lendo…" : "Importar .promob"}</Button>
            <Button variant="outline" onClick={exportLink} disabled={!scene || sharing}><Link2 className="mr-2 h-4 w-4" />{sharing ? "Gerando…" : "Exportar link HTTPS"}</Button>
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
            <Ambiente3DViewer parts={parts} textures={scene.textures} calibrations={calibrations} materialNames={scene.materialNames} selected={selected} hidden={hidden} activeModule={activeModule} explode={explode} xray={xray} colorMode={colorMode} resetKey={resetKey} focusKey={focusKey} onSelect={setSelected} />
            <div className="pointer-events-none absolute bottom-2 left-2 rounded bg-background/80 px-2 py-1 text-xs text-muted-foreground">
              Arrastar: girar · Botão direito/Shift: mover · Roda: zoom · Clique: selecionar
            </div>
          </div>
          <aside className="flex min-h-0 flex-col gap-2 overflow-y-auto rounded-lg border border-border bg-card p-3 text-sm">
            <div className="text-xs font-semibold uppercase text-muted-foreground">Peça selecionada</div>
            {sel ? (
              <>
                <div className="text-base font-semibold">{sel.id}</div>
                {sel.description ? <Info k="Descrição" v={sel.description} /> : null}
                <Info k="Medidas (mm)" v={[...sel.size].sort((a, b) => b - a).map((x) => Math.round(x * 10) / 10).join(" × ")} />
                <Info k="Material" v={sel.materialName} />
                <Info k="Referência visual" v={sel.appearanceSource === "original" ? "Projeto importado" : sel.appearanceSource === "catalog" ? "Catálogo de texturas" : "NÃO INFORMADO"} />
                <Info k="Fita" v={scene.materialNames[sel.edgeMaterial] ?? sel.edgeMaterial} />
                <Info k="Módulo" v={sel.module} />
                <Button size="sm" variant="outline" onClick={() => toggleHidden(selected)}>{hidden.has(selected) ? "Mostrar peça" : "Ocultar peça"}</Button>
              </>
            ) : <p className="text-muted-foreground">Clique numa peça no 3D ou na lista.</p>}
            <div className="mt-2 border-t border-border pt-2 text-xs font-semibold uppercase text-muted-foreground">Calibrar material</div>
            <select className="h-8 rounded border border-input bg-background px-2 text-sm" value={activeCalKey} disabled={!!sel}
              onChange={(e) => setCalMaterial(e.target.value)} aria-label="Material para calibrar">
              <option value="">Selecione um material</option>
              {materialOptions.map(([k, n]) => <option key={k} value={k}>{n}{calibrations[k] ? " •" : ""}</option>)}
            </select>
            {sel ? <p className="text-xs text-muted-foreground">Material da peça selecionada. Desmarque a peça para escolher outro.</p> : null}
            {activeCalKey ? (
              <div className="space-y-2">
                <CalSlider label="Brilho" min={0.5} max={1.5} step={0.01} value={activeCal.brightness} onChange={(v) => saveCalibration(activeCalKey, { ...activeCal, brightness: v })} />
                <CalSlider label="Contraste" min={0.5} max={1.5} step={0.01} value={activeCal.contrast} onChange={(v) => saveCalibration(activeCalKey, { ...activeCal, contrast: v })} />
                <CalSlider label="Saturação" min={0} max={2} step={0.01} value={activeCal.saturation} onChange={(v) => saveCalibration(activeCalKey, { ...activeCal, saturation: v })} />
                <CalSlider label="Escala do desenho" min={0.25} max={4} step={0.05} value={activeCal.scale} onChange={(v) => saveCalibration(activeCalKey, { ...activeCal, scale: v })} />
                <CalSlider label="Intensidade da textura" min={0} max={1} step={0.01} value={activeCal.textureMix} onChange={(v) => saveCalibration(activeCalKey, { ...activeCal, textureMix: v })} />
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs text-muted-foreground" htmlFor="cal-tint">Tonalidade</label>
                  <input id="cal-tint" type="color" value={activeCal.tint} onChange={(e) => saveCalibration(activeCalKey, { ...activeCal, tint: e.target.value })} className="h-7 w-12 rounded border border-input bg-background" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Button size="sm" variant={activeCal.rotation === 90 ? "default" : "outline"} onClick={() => saveCalibration(activeCalKey, { ...activeCal, rotation: activeCal.rotation === 90 ? 0 : 90 })}>Girar veio 90°</Button>
                  <Button size="sm" variant="outline" onClick={() => saveCalibration(activeCalKey, null)} disabled={!calibrations[activeCalKey]}>Restaurar padrão</Button>
                </div>
                <p className="text-xs text-muted-foreground">Salvo no projeto. Altera só a visualização 3D e o link do montador.</p>
              </div>
            ) : null}
            {scene.unknownMaterials.length > 0 && (
              <p className="mt-auto text-xs text-muted-foreground">Materiais sem referência visual: {scene.unknownMaterials.length}.</p>
            )}
          </aside>
        </div>
      )}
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
