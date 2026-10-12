import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Maximize2, ScanLine, X } from "lucide-react";
import { Ambiente3DViewer } from "@/components/cnc/Ambiente3DViewer";
import { QrScanner } from "@/components/cnc/QrScanner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import type { Promob3DScene } from "@/lib/cnc/promob-3d";
import { findPartByCode } from "@/lib/cnc/shared-scene";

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
  const [scene, setScene] = useState<Promob3DScene | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(-1);
  const [activeModule, setActiveModule] = useState("");
  const [focusKey, setFocusKey] = useState(0);
  const [resetKey, setResetKey] = useState(0);
  const [explode, setExplode] = useState(0);
  const [scan, setScan] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (!/^[0-9a-f-]{36}$/i.test(token)) { setError("Link inválido."); return; }
    supabase.rpc("get_shared_scene", { p_token: token }).then(({ data, error: e }) => {
      const d = data as { name: string; scene: Promob3DScene } | null;
      if (e || !d) { setError("Ambiente não encontrado ou link expirado."); return; }
      setScene(d.scene); setName(d.name);
    });
  }, [token]);

  const parts = scene?.parts ?? [];
  const sel = selected >= 0 ? parts[selected] : null;

  function locate(code: string) {
    const i = findPartByCode(parts, code);
    if (i < 0) { setMsg(`Peça "${code}" não pertence a este ambiente.`); return; }
    const p = parts[i]!;
    setActiveModule(p.moduleId || "Sem módulo");
    setSelected(i); setFocusKey((k) => k + 1); setScan(false); setMsg("");
  }

  if (error) return <div className="flex min-h-dvh items-center justify-center p-6 text-center text-muted-foreground">{error}</div>;
  if (!scene) return <div className="flex min-h-dvh items-center justify-center text-muted-foreground">Carregando ambiente…</div>;

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <header className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold">{name}</div>
          <div className="text-xs text-muted-foreground">{parts.length} peças</div>
        </div>
        <Button size="sm" variant="outline" onClick={() => { setActiveModule(""); setSelected(-1); setResetKey((k) => k + 1); }}>
          <Maximize2 className="mr-1 h-4 w-4" />Tudo
        </Button>
      </header>
      <div className="relative min-h-0 flex-1">
        <Ambiente3DViewer parts={parts} selected={selected} hidden={new Set()} activeModule={activeModule} explode={explode} xray={false} colorMode="material" resetKey={resetKey} focusKey={focusKey} onSelect={setSelected} />
        {scan && (
          <div className="absolute inset-x-2 top-2 rounded-lg border border-border bg-card p-3 shadow-lg">
            <div className="mb-2 flex items-center justify-between text-sm font-semibold">
              Aponte para o QR Code da etiqueta
              <button type="button" aria-label="Fechar" onClick={() => setScan(false)}><X className="h-4 w-4" /></button>
            </div>
            <QrScanner onCode={locate} autoStart />
          </div>
        )}
      </div>
      <footer className="space-y-2 border-t border-border p-3">
        {msg && <p className="text-sm text-destructive">{msg}</p>}
        {sel ? (
          <div className="text-sm">
            <div className="font-semibold">{sel.description || sel.name}</div>
            <div className="text-muted-foreground">
              {[...sel.size].sort((a, b) => b - a).map((x) => Math.round(x * 10) / 10).join(" × ")} mm · {sel.materialName} · Módulo {sel.module}
            </div>
            <div className="text-xs text-muted-foreground">ID {sel.id}</div>
          </div>
        ) : <p className="text-sm text-muted-foreground">Toque em Escanear e aponte para a etiqueta da peça.</p>}
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          Explodir
          <input className="flex-1" type="range" min={0} max={100} value={explode * 100} onChange={(e) => setExplode(Number(e.target.value) / 100)} />
        </label>
        <Button className="h-12 w-full text-base" onClick={() => { setMsg(""); setScan(true); }}>
          <ScanLine className="mr-2 h-5 w-5" />Escanear etiqueta
        </Button>
      </footer>
    </div>
  );
}
