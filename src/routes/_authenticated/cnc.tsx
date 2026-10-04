import { autoToolForLayer, layerHoleDiameter, hole35Candidates, resolveHole35Tool } from "@/lib/cnc/cnc/tool-manager";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { customBrandLogo, ensureBrandProfiles, fetchMachineBrands, type MachineBrand } from "@/lib/cnc/machine-brands";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Copy, Download, Pencil, Plus, Save, TextCursorInput, Trash2, Upload, X } from "lucide-react";
import { PageHeader } from "@/components/cnc/AppShell";
import { useCnc } from "@/lib/cnc/store";
import { downloadBlob } from "@/lib/cnc/exporters";
import { buildAllTapsZip, cncSettingsOf, exportSheetTap, postUsesNegativeCoords, type SheetTapResult } from "@/lib/cnc/cnc/cnc-exporter";
import { CNC_OP_KINDS, CNC_OP_LABELS, type CncSettings, type CncTool } from "@/lib/cnc/cnc/types";
import { SHEET_ORIGIN_LABELS, type SheetOrigin } from "@/lib/cnc/coordinates";
import { buildHoleLayerMap, layerNameForOperation } from "@/lib/cnc/dxf";
import { applyProfile, clearProfileSettings, fillProfile, loadProfiles, markBuiltinDeleted, profileFromSettings, renameProfile, saveProfiles, type MachineProfile } from "@/lib/cnc/cnc/profiles";
import { profileBrand } from "@/lib/cnc/cnc/profile-brand";
import { mergeTools, parseVtdb } from "@/lib/cnc/cnc/vtdb-import";
import { parseVectricPp } from "@/lib/cnc/cnc/vectric-pp";
import { cn } from "@/lib/utils";
import { ToolpathSimulation } from "@/components/cnc/ToolpathSimulation";
import { ToolPresetsPanel } from "@/components/cnc/ToolPresetsPanel";
import raizenLogo from "@/assets/logo-raizen.png.asset.json";
import machLogo from "@/assets/logo-mach.png.asset.json";
import etoolsLogo from "@/assets/logo-etools.png.asset.json";

export const Route = createFileRoute("/_authenticated/cnc")({
  head: () => ({
    meta: [
      { title: "Exportar para CNC — CNC NEST PRO" },
      { name: "description", content: "Gera arquivos de máquina por chapa otimizada com pós-processador configurável (Raizen Solid TAF ou .pp do Vectric/Aspire), com simulação e validação." },
      { property: "og:title", content: "Exportar para CNC — CNC NEST PRO" },
      { property: "og:description", content: "Arquivos de máquina validados por chapa, com pós-processador configurável." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CncPage,
});

const num = (v: string) => (v.trim() === "" ? NaN : Number(v.replace(",", ".")));
const profileLogo = (profile: MachineProfile, brands: MachineBrand[] = []) => {
  const custom = customBrandLogo(profile, brands);
  if (custom) return custom;
  const brand = profileBrand(profile.name, profile.settings.machineName);
  return brand === "raizen" ? raizenLogo.url : brand === "mach" ? machLogo.url : brand === "etools" ? etoolsLogo.url : null;
};

function CncPage() {
  const { nesting, nestingStale, pieces, project, setProject } = useCnc();
  const cnc = cncSettingsOf(project.settings);
  const [idx, setIdx] = useState(0);
  const [profiles, setProfiles] = useState<MachineProfile[]>(() => loadProfiles());
  const [profileName, setProfileName] = useState("");
  const [brands, setBrands] = useState<MachineBrand[]>([]);
  useEffect(() => {
    fetchMachineBrands()
      .then((list) => {
        setBrands(list);
        setProfiles((prev) => {
          const next = ensureBrandProfiles(prev, list);
          saveProfiles(next);
          return next;
        });
      })
      .catch(() => {});
  }, []);
  const [activeProfileId, setActiveProfileId] = useState<string | null>(null);
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [renamingProfileId, setRenamingProfileId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [loadingVtdb, setLoadingVtdb] = useState(false);
  const [toolsVersion, setToolsVersion] = useState(0);
  const [loadingPp, setLoadingPp] = useState(false);
  const vtdbInputRef = useRef<HTMLInputElement>(null);
  const ppInputRef = useRef<HTMLInputElement>(null);

  const importPostProcessor = async (file: File) => {
    setLoadingPp(true);
    try {
      const text = await file.text();
      if (/raizen/i.test(text) && /solid/i.test(text)) {
        save({ postProcessor: "RAIZEN SOLID TAF", activePostId: null });
        toast.success(`Pós-processador "${file.name}" reconhecido: RAIZEN SOLID TAF aplicado.`);
        return;
      }
      const parsed = parseVectricPp(text);
      const id = `pp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const customPosts = [...(cnc.customPosts ?? []), { id, name: parsed.name, extension: parsed.extension, source: text }];
      save({ customPosts, activePostId: id, postProcessor: parsed.name });
      toast.success(
        `Pós "${parsed.name}" importado: saída .${parsed.extension}, ${Object.keys(parsed.blocks).length} blocos reconhecidos. Ele já está ativo.`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao ler o arquivo de pós-processador.");
    } finally {
      setLoadingPp(false);
    }
  };

  const selectPost = (id: string) => {
    if (!id) {
      save({ activePostId: null, postProcessor: "RAIZEN SOLID TAF" });
      return;
    }
    const p = cnc.customPosts?.find((x) => x.id === id);
    if (p) save({ activePostId: id, postProcessor: p.name });
  };

  const deleteActivePost = () => {
    const active = cnc.customPosts?.find((x) => x.id === cnc.activePostId);
    if (!active) return;
    save({
      customPosts: (cnc.customPosts ?? []).filter((x) => x.id !== active.id),
      activePostId: null,
      postProcessor: "RAIZEN SOLID TAF",
    });
    toast.success(`Pós "${active.name}" removido. Raizen Solid TAF voltou a ser o ativo.`);
  };

  const saveCurrentAsProfile = () => {
    const name = profileName.trim() || cnc.machineName || "Perfil sem nome";
    const existing = profiles.find((p) => p.name === name);
    const next = existing
      ? profiles.map((p) => (p.id === existing.id ? fillProfile(p, cnc) : p))
      : [...profiles, profileFromSettings(name, cnc)];
    setProfiles(next);
    saveProfiles(next);
    setProfileName("");
    toast.success(`Perfil "${name}" salvo`);
  };

  const applyProfileById = (id: string) => {
    const p = profiles.find((x) => x.id === id);
    if (!p) return;
    save(applyProfile(p, cnc));
    setActiveProfileId(id);
    toast.success(`Perfil "${p.name}" aplicado ao projeto`);
  };

  const startEditProfile = (id: string) => {
    const p = profiles.find((x) => x.id === id);
    if (!p) return;
    // Perfil vazio (fixo ou de marca): não aplica configuração vazia na tela;
    // apenas entra em modo de edição para gravar a configuração atual nele.
    if (!p.empty) save(applyProfile(p, cnc));
    setEditingProfileId(id);
    toast.success(`Editando "${p.name}" — ajuste e clique em Salvar alterações.`);
  };

  const duplicateProfile = (id: string) => {
    const p = profiles.find((x) => x.id === id);
    if (!p || p.empty) return;
    const { brandId: _brandId, ...rest } = p;
    const copy: MachineProfile = {
      ...rest,
      id: `profile-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: `${p.name} (cópia)`,
      createdAt: new Date().toISOString(),
      settings: structuredClone(p.settings),
      builtin: false,
    };
    const next = [...profiles, copy];
    setProfiles(next);
    saveProfiles(next);
    toast.success(`Perfil duplicado como "${copy.name}".`);
  };

  const saveProfileEdits = (id: string) => {
    const p = profiles.find((x) => x.id === id);
    if (!p) return;
    const next = profiles.map((x) => (x.id === id ? fillProfile(x, cnc) : x));
    setProfiles(next);
    saveProfiles(next);
    setEditingProfileId(null);
    toast.success(`Alterações salvas no perfil "${p.name}".`);
  };

  const deleteProfile = (id: string) => {
    const target = profiles.find((p) => p.id === id);
    if (!target) return;
    // Perfis de marcas cadastradas (tela Máquinas): só limpa a configuração —
    // a exclusão definitiva é feita na tela Máquinas, removendo o perfil da marca.
    if (target.brandId) {
      const next = profiles.map((p) => (p.id === id ? clearProfileSettings(p) : p));
      setProfiles(next);
      saveProfiles(next);
      toast.success(`Configuração de "${target.name}" limpa. O perfil permanece disponível.`);
      return;
    }
    // Perfis fixos de código e perfis comuns: exclusão definitiva, sem recriação.
    if (!window.confirm(`Excluir o perfil "${target.name}"? Essa ação não pode ser desfeita.`)) return;
    markBuiltinDeleted(id);
    const next = profiles.filter((p) => p.id !== id);
    setProfiles(next);
    saveProfiles(next);
    if (activeProfileId === id) setActiveProfileId(null);
    if (editingProfileId === id) setEditingProfileId(null);
    toast.success(`Perfil "${target.name}" excluído.`);
  };

  const startRenameProfile = (id: string) => {
    const p = profiles.find((x) => x.id === id);
    if (!p) return;
    setRenamingProfileId(id);
    setRenameDraft(p.name);
  };

  const saveProfileRename = (id: string) => {
    const p = profiles.find((x) => x.id === id);
    if (!p) return;
    const next = profiles.map((x) => (x.id === id ? renameProfile(x, renameDraft) : x));
    setProfiles(next);
    saveProfiles(next);
    setRenamingProfileId(null);
    toast.success(`Perfil renomeado para "${next.find((x) => x.id === id)?.name}".`);
  };

  const updateProfileOrigin = (id: string, origin: SheetOrigin) => {
    const next = profiles.map((p) => (p.id === id ? { ...p, settings: { ...p.settings, sheetOrigin: origin } } : p));
    setProfiles(next);
    saveProfiles(next);
    const p = next.find((x) => x.id === id);
    if (p) toast.success(`Ponto zero de "${p.name}": ${SHEET_ORIGIN_LABELS[origin]}. Clique em Aplicar para usar no projeto.`);
  };

  const save = (patch: Partial<CncSettings>) =>
    setProject({ ...project, settings: { ...project.settings, cnc: { ...cnc, ...patch } } });

  const results = useMemo<SheetTapResult[]>(
    () => (nesting ? nesting.sheets.map((s) => exportSheetTap(s, pieces, project.settings)) : []),
    [nesting, pieces, project.settings],
  );
  const r = results[Math.min(idx, results.length - 1)];

  // Camadas realmente presentes na chapa selecionada (mesmos nomes do DXF).
  const sheetLayers = useMemo<string[]>(() => {
    if (!nesting || !r) return [];
    const sheet = nesting.sheets.find((s) => s.index === r.sheet.index);
    if (!sheet) return [];
    const byId = new Map(pieces.map((p) => [p.id, p]));
    const sheetPieces = sheet.items.map((i) => byId.get(i.pieceId)).filter((p): p is NonNullable<typeof p> => !!p);
    const holeMap = buildHoleLayerMap(sheetPieces);
    const layers = new Set<string>(["01_CORTE"]);
    for (const p of sheetPieces)
      for (const op of p.operations) {
        if (op.face === "BOTTOM") continue;
        layers.add(layerNameForOperation(op, holeMap));
      }
    return Array.from(layers).sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));
  }, [nesting, r, pieces]);

  const updateTool = (i: number, patch: Partial<CncTool>) =>
    save({ tools: cnc.tools.map((t, k) => (k === i ? { ...t, ...patch } : t)) });

  const [tab, setTab] = useState<"simulacao" | "configuracoes">("simulacao");

  return (
    <div className="cnc-page sheet-workspace-page flex min-h-0 flex-col">
      <PageHeader title="Exportar para CNC" />
      <div className="flex items-center gap-1 border-b border-border px-1" role="tablist" aria-label="Guias da tela CNC">
        {([
          ["simulacao", "Simulação e exportação"],
          ["configuracoes", "Configurações CNC / Pós-processador"],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={cn(
              "rounded-t border-b-2 px-4 py-2 text-sm font-medium transition-colors",
              tab === key
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="sheet-workspace grid min-h-0 flex-1 gap-3">

      {tab === "configuracoes" && (
      <aside className="sheet-workspace-side grid min-w-0 content-start gap-4 overflow-y-auto pl-1 xl:grid-cols-2" aria-label="Configurações CNC">
        <h2 className="text-sm font-semibold xl:col-span-2">Configurações CNC / Pós-processador</h2>

        <div className="grid content-start gap-4">
        <div className="rounded border border-border bg-secondary/30 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2"><p className="tech-label">Perfis de máquina (reutilizáveis em qualquer projeto)</p><Link to="/maquinas" className="text-xs text-primary underline">Cadastrar marcas e perfis</Link></div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              className="rounded border border-input bg-card px-2 py-1 text-sm"
              placeholder="Nome do perfil (ex.: Raizen MDF 15mm)"
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
            />
            <button type="button" onClick={saveCurrentAsProfile} className="flex items-center gap-1.5 rounded bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground">
              <Save className="size-4" /> Salvar configuração atual como perfil
            </button>
          </div>
          <ul className="space-y-2">
              {profiles.map((p) => {
                const isActive = p.id === activeProfileId;
                const isEditing = p.id === editingProfileId;
                const logo = profileLogo(p, brands);
                const isEmpty = p.empty || p.settings.tools.length === 0;
                return (
                <li key={p.id} className={cn(
                  "flex min-w-0 flex-col gap-2 rounded border p-3 text-sm transition-colors",
                  isEditing
                    ? "border-warning bg-warning/10 ring-1 ring-warning"
                    : isActive
                      ? "border-primary bg-primary/10 ring-1 ring-primary"
                      : "border-border bg-card",
                )}>
                  {logo && (
                    <div className="flex h-24 w-full items-center justify-center border-b border-border pb-3">
                      <img src={logo} alt={`Logo ${p.name}`} className="max-h-full w-auto max-w-[min(100%,16rem)] object-contain" />
                    </div>
                  )}
                  <span className="flex flex-wrap items-center gap-2">
                    {renamingProfileId === p.id ? (
                      <span className="flex flex-wrap items-center gap-1">
                        <input
                          className="rounded border border-input bg-card px-2 py-0.5 text-sm"
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          aria-label={`Novo nome do perfil ${p.name}`}
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={() => saveProfileRename(p.id)}
                          className="rounded bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground"
                        >
                          Salvar nome
                        </button>
                        <button
                          type="button"
                          onClick={() => setRenamingProfileId(null)}
                          className="rounded border border-border px-2 py-0.5 text-xs hover:bg-secondary"
                        >
                          Cancelar
                        </button>
                      </span>
                    ) : (
                      <span className="break-words font-semibold">{p.name}</span>
                    )}
                    {isActive && (
                      <span className="rounded bg-primary px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary-foreground">Em uso</span>
                    )}
                    {isEditing && (
                      <span className="rounded bg-warning px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-warning-foreground">Editando</span>
                    )}
                  </span>
                  {isEmpty ? (
                    <span className="text-xs leading-relaxed text-muted-foreground">
                      Sem configuração salva — ajuste as ferramentas e salve com o nome "{p.name}" para preencher este perfil.
                    </span>
                  ) : (
                    <span className="text-xs leading-relaxed text-muted-foreground">
                      {p.settings.tools.length} ferramentas · Z seguro {p.settings.safeZ} · sobrecorte {p.settings.throughOvercut}
                    </span>
                  )}
                  <div className="flex flex-wrap items-end justify-between gap-2 border-t border-border pt-2">
                    <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
                      Ponto zero padrão
                      <select
                        aria-label={`Ponto zero padrão do perfil ${p.name}`}
                        className="max-w-full rounded border border-input bg-card px-1.5 py-1 text-xs text-foreground"
                        value={p.settings.sheetOrigin ?? "bl"}
                        onChange={(e) => updateProfileOrigin(p.id, e.target.value as SheetOrigin)}
                      >
                        {(Object.keys(SHEET_ORIGIN_LABELS) as SheetOrigin[]).map((o) => (
                          <option key={o} value={o}>{SHEET_ORIGIN_LABELS[o]}</option>
                        ))}
                      </select>
                    </label>
                    <span className="flex flex-wrap items-center gap-1">
                    {isEditing ? (
                      <>
                        <button
                          type="button"
                          onClick={() => saveProfileEdits(p.id)}
                          className="flex items-center gap-1 rounded bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground"
                        >
                          <Save className="size-3" /> Salvar alterações
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingProfileId(null)}
                          className="flex items-center gap-1 rounded border border-border px-2 py-0.5 text-xs hover:bg-secondary"
                        >
                          <X className="size-3" /> Cancelar
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => applyProfileById(p.id)}
                          title={isEmpty ? "Perfil sem configuração salva — apenas marca como em uso, sem alterar a tela" : undefined}
                          className="rounded border border-border px-2 py-0.5 text-xs hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Aplicar
                        </button>
                        <button
                          type="button"
                          onClick={() => startRenameProfile(p.id)}
                          title="Renomear este perfil"
                          aria-label={`Renomear perfil ${p.name}`}
                          className="rounded p-1 hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <TextCursorInput className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => startEditProfile(p.id)}
                          disabled={isEmpty && !p.builtin && !p.brandId}
                          title={isEmpty ? "Gravar a configuração atual neste perfil" : "Editar a configuração salva deste perfil"}
                          aria-label={`Editar perfil ${p.name}`}
                          className="rounded p-1 hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Pencil className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => duplicateProfile(p.id)}
                          disabled={isEmpty}
                          title={isEmpty ? "Perfil sem configuração salva" : "Duplicar este perfil com a mesma configuração"}
                          aria-label={`Duplicar perfil ${p.name}`}
                          className="rounded p-1 hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Copy className="size-3.5" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      aria-label={p.brandId ? `Limpar configuração do perfil ${p.name}` : `Excluir perfil ${p.name}`}
                      title={p.brandId ? "Limpar configuração (o perfil da marca permanece — exclua na tela Máquinas)" : "Excluir perfil definitivamente"}
                      disabled={(!!p.brandId && isEmpty) || isEditing}
                      onClick={() => deleteProfile(p.id)}
                      className="rounded p-1 hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                    </span>
                  </div>
                </li>
                );
              })}
            </ul>
        </div>

        <div className="rounded border border-border bg-secondary/30 p-3">
          <p className="tech-label mb-2">Ferramentas</p>
          <ToolPresetsPanel tools={cnc.tools} onApply={(tools) => { save({ tools, hole35Tool: null }); setToolsVersion((v) => v + 1); }} />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-xs">
              <thead className="text-left text-muted-foreground">
                <tr><th className="p-1">Ferramenta</th><th className="p-1">Descrição</th><th className="p-1">Diâmetro</th><th className="p-1">Spindle</th><th className="p-1">Avanço corte</th><th className="p-1">Avanço mergulho</th><th className="p-1">Prof. por passada (0 = única)</th><th /></tr>
              </thead>
              <tbody key={toolsVersion}>
                {cnc.tools.map((t, i) => (
                  <tr key={i} className="border-t border-border">
                    <td className="p-1"><input className="rounded border border-input bg-card px-2 py-1 text-xs w-16" value={t.number} onChange={(e) => updateTool(i, { number: num(e.target.value) })} /></td>
                    <td className="p-1"><input className="w-full rounded border border-input bg-card px-2 py-1 text-sm" value={t.description} onChange={(e) => updateTool(i, { description: e.target.value })} /></td>
                    <td className="p-1"><input className="rounded border border-input bg-card px-2 py-1 text-xs w-20" defaultValue={t.diameter} onBlur={(e) => updateTool(i, { diameter: num(e.target.value) })} /></td>
                    <td className="p-1"><input className="rounded border border-input bg-card px-2 py-1 text-xs w-24" defaultValue={t.spindle} onBlur={(e) => updateTool(i, { spindle: num(e.target.value) })} /></td>
                    <td className="p-1"><input className="rounded border border-input bg-card px-2 py-1 text-xs w-24" defaultValue={t.feed} onBlur={(e) => updateTool(i, { feed: num(e.target.value) })} /></td>
                    <td className="p-1"><input className="rounded border border-input bg-card px-2 py-1 text-xs w-24" defaultValue={t.plungeFeed} onBlur={(e) => updateTool(i, { plungeFeed: num(e.target.value) })} /></td>
                    <td className="p-1"><input className="rounded border border-input bg-card px-2 py-1 text-xs w-20" defaultValue={t.passDepth} onBlur={(e) => updateTool(i, { passDepth: num(e.target.value) })} /></td>
                    <td className="p-1"><button type="button" aria-label="Remover ferramenta" onClick={() => save({ tools: cnc.tools.filter((_, k) => k !== i) })} className="rounded p-1 hover:bg-secondary"><Trash2 className="size-3.5" /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => save({ tools: [...cnc.tools, { number: Math.max(0, ...cnc.tools.map((t) => t.number)) + 1, description: "Nova ferramenta", diameter: 6, spindle: 18000, feed: 3000, plungeFeed: 500, passDepth: 0 }] })} className="flex items-center gap-1 rounded border border-border px-2 py-1 text-xs hover:bg-secondary">
              <Plus className="size-3.5" /> Adicionar ferramenta
            </button>
            <button type="button" disabled={loadingVtdb} onClick={() => vtdbInputRef.current?.click()} className="flex items-center gap-1 rounded border border-border px-2 py-1 text-xs hover:bg-secondary disabled:opacity-40">
              <Upload className="size-3.5" /> {loadingVtdb ? "Lendo arquivo…" : "Importar ferramentas (.vtdb)"}
            </button>
            <input
              ref={vtdbInputRef}
              type="file"
              accept=".vtdb"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                setLoadingVtdb(true);
                try {
                  const tools = await parseVtdb(file);
                  if (cnc.tools.length > 0) {
                    const replace = window.confirm(
                      `O projeto já tem ${cnc.tools.length} ferramentas cadastradas.\n\nOK = Substituir tudo pelas ${tools.length} do arquivo\nCancelar = Mesclar (manter as atuais e acrescentar as novas)`,
                    );
                    if (replace) {
                      save({ tools });
                      toast.success(`${tools.length} ferramentas importadas de ${file.name} (lista substituída)`);
                    } else {
                      const merged = mergeTools(cnc.tools, tools);
                      save({ tools: merged });
                      toast.success(`${tools.length} ferramentas mescladas de ${file.name} (total: ${merged.length})`);
                    }
                  } else {
                    save({ tools });
                    toast.success(`${tools.length} ferramentas importadas de ${file.name}`);
                  }
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Falha ao ler o arquivo .vtdb");
                } finally {
                  setLoadingVtdb(false);
                }
              }}
            />
          </div>
        </div>
        </div>

        <div className="grid gap-3">
          <Field label="Nome da máquina"><input className="w-full rounded border border-input bg-card px-2 py-1 text-sm" value={cnc.machineName} onChange={(e) => save({ machineName: e.target.value })} /></Field>
          <Field label="Pós-processador">
            <div className="flex items-center gap-2">
              <select
                aria-label="Pós-processador"
                className="w-full rounded border border-input bg-card px-2 py-1 text-sm"
                value={cnc.activePostId ?? ""}
                onChange={(e) => selectPost(e.target.value)}
              >
                <option value="">RAIZEN SOLID TAF (embutido)</option>
                {(cnc.customPosts ?? []).map((p) => (
                  <option key={p.id} value={p.id}>{p.name} (.{p.extension})</option>
                ))}
              </select>
              <button type="button" disabled={loadingPp} onClick={() => ppInputRef.current?.click()} className="flex shrink-0 items-center gap-1 rounded border border-border px-2 py-1 text-xs hover:bg-secondary disabled:opacity-40">
                <Upload className="size-3.5" /> {loadingPp ? "Lendo…" : "Importar .pp"}
              </button>
              {cnc.activePostId && (
                <button type="button" aria-label="Excluir pós-processador ativo" title="Excluir pós importado" onClick={deleteActivePost} className="shrink-0 rounded p-1.5 hover:bg-secondary">
                  <Trash2 className="size-3.5" />
                </button>
              )}
              <input
                ref={ppInputRef}
                type="file"
                accept=".pp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void importPostProcessor(file);
                }}
              />
            </div>
          </Field>
          {(() => {
            const ap = cnc.customPosts?.find((x) => x.id === cnc.activePostId);
            if (!ap) return null;
            const neg = postUsesNegativeCoords(ap);
            return (
              <Field label="Sinal das coordenadas">
                <select
                  aria-label="Sinal das coordenadas"
                  className="w-full rounded border border-input bg-card px-2 py-1 text-sm"
                  value={neg ? "neg" : "pos"}
                  onChange={(e) => save({ customPosts: (cnc.customPosts ?? []).map((x) => (x.id === ap.id ? { ...x, negativeCoords: e.target.value === "neg" } : x)) })}
                >
                  <option value="pos">Positivas (eixos espelhados a partir do zero)</option>
                  <option value="neg">Negativas a partir do zero (ex.: TurboDuo)</option>
                </select>
              </Field>
            );
          })()}
          <Field label="Unidade"><input className="w-full rounded border border-input bg-card px-2 py-1 text-sm" value="mm" readOnly /></Field>
          <Field label="Ponto zero da chapa">
            <select
              aria-label="Ponto zero da chapa"
              className="w-full rounded border border-input bg-card px-2 py-1 text-sm"
              value={cnc.sheetOrigin ?? "bl"}
              onChange={(e) => save({ sheetOrigin: e.target.value as SheetOrigin })}
            >
              {(Object.keys(SHEET_ORIGIN_LABELS) as SheetOrigin[]).map((o) => (
                <option key={o} value={o}>{SHEET_ORIGIN_LABELS[o]}</option>
              ))}
            </select>
          </Field>
          <Field label="Autor no cabeçalho"><input className="w-full rounded border border-input bg-card px-2 py-1 text-sm" value={cnc.author} onChange={(e) => save({ author: e.target.value })} /></Field>
          <NumField label="Altura de segurança (Z)" value={cnc.safeZ} onChange={(v) => save({ safeZ: v })} />
          <NumField label="Z de troca de ferramenta" value={cnc.toolChangeZ} onChange={(v) => save({ toolChangeZ: v })} />
          <NumField label="Sobrecorte no corte total (mm)" value={cnc.throughOvercut} onChange={(v) => save({ throughOvercut: v })} />
          <NumField label="Compensação do recorte interno (mm)" value={cnc.innerCutOffset} onChange={(v) => save({ innerCutOffset: v })} />
          <Field label="Rampa suave na entrada">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={cnc.rampEnabled ?? true} onChange={(e) => save({ rampEnabled: e.target.checked })} /> Adicionar rampas (T{cnc.rampTool ?? 3})</label>
          </Field>
          <NumField label="Ferramenta com rampa (T)" value={cnc.rampTool ?? 3} onChange={(v) => save({ rampTool: v })} />
          <NumField label="Distância da rampa (mm)" value={cnc.rampDistance ?? 40} onChange={(v) => save({ rampDistance: v })} />
          <NumField label="Peça pequena: área abaixo de (m²)" value={cnc.smallPieceArea ?? 0.1} onChange={(v) => save({ smallPieceArea: v })} />
          <NumField label="Película na 1ª passagem (mm)" value={cnc.onionSkin ?? 1} onChange={(v) => save({ onionSkin: v })} />
        </div>

        <div className="xl:col-span-2">
          <p className="tech-label mb-2">Ferramenta por camada da chapa{r ? ` — ${r.filename.replace(".tap", "")}` : ""}</p>
          {sheetLayers.length === 0 ? (
            <p className="text-xs text-muted-foreground">Execute o nesting para listar as camadas das chapas.</p>
          ) : (
            <div className="grid gap-2">
              {sheetLayers.map((layer) => {
                const auto = autoToolForLayer(layer, cnc);
                const d = layerHoleDiameter(layer);
                const manual = cnc.toolByLayer[layer] != null;
                return (
                <Field key={layer} label={`${layer}${d !== null ? (manual ? " · MANUAL" : auto ? " · AUTO" : "") : ""}`}>
                  <select
                    className="w-full rounded border border-input bg-card px-2 py-1 text-sm"
                    value={cnc.toolByLayer[layer] ?? ""}
                    onChange={(e) => save({ toolByLayer: { ...cnc.toolByLayer, [layer]: e.target.value === "" ? null : Number(e.target.value) } })}
                  >
                    <option value="">{auto ? `Automático (T${auto.number} · ${auto.description} Ø${auto.diameter})` : d !== null && !(Math.abs(d - 35) <= 0.05 && cnc.hole35Mode !== "DRILL") ? `Sem broca Ø${d} no banco — padrão` : "— padrão por tipo —"}</option>
                    {cnc.tools.map((t) => <option key={t.number} value={t.number}>T{t.number} · {t.description} Ø{t.diameter}</option>)}
                  </select>
                </Field>
                );
              })}
            </div>
          )}
          <p className="mt-2 text-xs text-muted-foreground">A escolha vale para todas as chapas que têm a mesma camada. Camadas sem ferramenta específica usam o padrão por tipo abaixo.</p>
          {(() => {
            const cands = hole35Candidates(cnc);
            const chosen = resolveHole35Tool(cnc);
            const manualOk = cnc.hole35Tool != null && cands.some((t) => t.number === cnc.hole35Tool);
            const drill = cnc.hole35Mode === "DRILL";
            return (
              <div className="mt-3 grid max-w-2xl gap-3 sm:grid-cols-2">
                <Field label="Furo Ø35 mm (dobradiça)">
                  <select
                    className="w-full rounded border border-input bg-card px-2 py-1 text-sm"
                    value={cnc.hole35Mode}
                    onChange={(e) => save({ hole35Mode: e.target.value as "BORE" | "DRILL", hole35Tool: null })}
                  >
                    <option value="BORE">Furo interpolado com fresa (G2/G3)</option>
                    <option value="DRILL">Furo com broca Ø35 (furação direta)</option>
                  </select>
                </Field>
                <Field label={drill ? "Broca do furo Ø35" : "Fresa da interpolação Ø35"}>
                  <select
                    className="w-full rounded border border-input bg-card px-2 py-1 text-sm"
                    value={manualOk ? String(cnc.hole35Tool) : ""}
                    onChange={(e) => save({ hole35Tool: e.target.value ? Number(e.target.value) : null })}
                  >
                    <option value="">{chosen ? `Automático (T${chosen.number} · ${chosen.description} Ø${chosen.diameter})` : "— nenhuma compatível —"}</option>
                    {cands.map((t) => (
                      <option key={t.number} value={t.number}>T{t.number} · {t.description} Ø{t.diameter}</option>
                    ))}
                  </select>
                  <span className="mt-1 block text-xs">
                    {chosen ? (
                      <span className="text-muted-foreground">{manualOk ? "MANUAL" : "AUTO"} — usando T{chosen.number}</span>
                    ) : (
                      <span className="text-destructive">{drill ? "Cadastre ou importe uma broca Ø35." : "Cadastre ou importe uma fresa menor que Ø35."}</span>
                    )}
                  </span>
                </Field>
              </div>
            );
          })()}
        </div>

        <details className="rounded border border-border bg-secondary/30 p-3 xl:col-span-2">
          <summary className="cursor-pointer text-xs font-medium">Padrão por tipo de operação (fallback)</summary>
          <div className="mt-3 grid gap-2">
            {CNC_OP_KINDS.map((k) => (
              <Field key={k} label={CNC_OP_LABELS[k]}>
                <select className="w-full rounded border border-input bg-card px-2 py-1 text-sm" value={cnc.toolFor[k] ?? ""} onChange={(e) => save({ toolFor: { ...cnc.toolFor, [k]: e.target.value === "" ? null : Number(e.target.value) } })}>
                  <option value="">— não definida —</option>
                  {cnc.tools.map((t) => <option key={t.number} value={t.number}>T{t.number} · {t.description} Ø{t.diameter}</option>)}
                </select>
              </Field>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Furos com diâmetro diferente da broca da camada são feitos por interpolação circular (G2/G3) com a ferramenta de "Furo interpolado".</p>
        </details>
      </aside>
      )}

      {tab === "simulacao" && (!nesting || !r ? (
        <p className="technical-viewer flex min-h-0 items-center justify-center p-6 text-sm text-muted-foreground">Execute o nesting para gerar os arquivos .TAP.</p>
      ) : (
        <section className="cnc-console flex min-h-0 min-w-0 flex-col overflow-hidden border border-border bg-card" aria-label="Visualização CNC">
          {nestingStale && (
            <p className="flex items-center gap-2 border-b border-warning/40 bg-warning/10 px-4 py-2 text-xs font-medium text-warning">
              <AlertTriangle className="size-4" /> NESTING DESATUALIZADO — reprocesse o nesting antes de exportar os arquivos .TAP.
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-4 py-3 sm:px-5">
            <div className="flex min-w-0 items-center gap-3">
              <span className={cn("size-2.5 shrink-0 rounded-full", r.text ? "bg-success" : "bg-critical")} />
              <div>
                <h2 className="font-display text-sm font-semibold">Console de simulação CNC</h2>
                <p className="num text-xs text-muted-foreground">{r.filename} · {r.sheet.width} × {r.sheet.height} mm · espessura {r.sheet.thickness ?? "NÃO INFORMADA"}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="Selecionar chapa" className="h-9 rounded border border-input bg-card px-2 text-sm" value={idx} onChange={(e) => setIdx(Number(e.target.value))}>
              {results.map((x, i) => (
                <option key={i} value={i}>{x.filename.replace(".tap", "")} {x.text ? "✓" : "✗"}</option>
              ))}
              </select>
              <button type="button" disabled={!r.text || nestingStale} onClick={() => { if (!r.text || nestingStale) return; downloadBlob(r.text, r.filename); toast.success(`${r.filename} exportado`); }} className="flex h-9 items-center gap-1.5 rounded bg-primary px-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-40">
              <Download className="size-4" /> EXPORTAR TAP
              </button>
              {results.length > 1 && (
              <button type="button" disabled={nestingStale || results.some((x) => !x.text)} onClick={async () => { if (nestingStale) return; const z = await buildAllTapsZip(results); if (z) downloadBlob(z, "CHAPAS_TAP.zip"); }} className="flex h-9 items-center gap-1.5 rounded border border-border bg-card px-3 text-sm font-medium hover:bg-secondary disabled:opacity-40">
                <Download className="size-4" /> Exportar todas (ZIP)
              </button>)}
            </div>
          </div>

          <div className="grid divide-y divide-border border-b border-border bg-muted/40 sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:grid-cols-[1.5fr_1fr_1fr_1.25fr]">
            <div className="px-4 py-3">
              <p className="tech-label mb-2">Operações programadas</p>
              <div className="flex flex-wrap gap-x-4 gap-y-1 num text-xs">
                <span>Furos <strong>{r.counts.DRILL + r.counts.BORE}</strong></span>
                <span>Rasgos <strong>{r.counts.SLOT}</strong></span>
                <span>Canais <strong>{r.counts.CHANNEL}</strong></span>
                <span>Recortes <strong>{r.counts.INNER_CUT}</strong></span>
                <span>Pockets <strong>{r.counts.POCKET}</strong></span>
                <span>Externos <strong>{r.counts.OUTER_CUT}</strong></span>
                <span>Peças pequenas (2 passagens) <strong>{r.smallPieces}</strong></span>
                <span>Deslocamento em vazio <strong>{(r.travel.rapid / 1000).toFixed(1)} m</strong></span>
                <span>Percurso de corte <strong>{(r.travel.cut / 1000).toFixed(1)} m</strong></span>
              </div>
            </div>
            <div className="px-4 py-3">
              <p className="tech-label mb-2">Ferramentas</p>
              <p className="num text-sm font-semibold">{r.toolsUsed.map((t) => `T${t}`).join(" · ") || "—"}</p>
            </div>
            <div className="px-4 py-3">
              <p className="tech-label mb-2">Movimentos</p>
              <p className="num text-xs">G00 {r.moveCounts.G00} · G1 {r.moveCounts.G1} · G2 {r.moveCounts.G2} · G3 {r.moveCounts.G3}</p>
            </div>
            <div className={cn("px-4 py-3", r.text ? "text-success" : "text-critical")}>
              <p className="tech-label mb-2">Validação do arquivo</p>
              <p className="flex items-center gap-1.5 text-sm font-semibold">
                {r.text ? <CheckCircle2 className="size-4" /> : <AlertTriangle className="size-4" />}
                {r.text ? "Aprovado para exportação" : "Exportação bloqueada"}
              </p>
              {r.issues.length > 0 && <ul className="mt-1 max-h-20 overflow-y-auto text-xs">{r.issues.map((i, k) => <li key={k}>{i.level === "ERROR" ? "ERRO" : "AVISO"}: {i.message}</li>)}</ul>}
            </div>
          </div>

          <div className="flex min-h-0 min-w-0 flex-1 flex-col p-2">
            <ToolpathSimulation result={r} pieces={pieces} tools={cnc.tools} />
          </div>
        </section>
      ))}
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="tech-label">{label}</span>
      {children}
    </label>
  );
}

function NumField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <Field label={label}>
      <input className="w-full rounded border border-input bg-card px-2 py-1 text-sm" type="number" step="0.001" defaultValue={value} onBlur={(e) => { const v = num(e.target.value); if (Number.isFinite(v)) onChange(v); }} />
    </Field>
  );
}
