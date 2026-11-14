import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Check, ChevronDown, ChevronUp, Download, ImagePlus, Printer, RotateCcw, Save, Tags, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/cnc/AppShell";
import { useCnc } from "@/lib/cnc/store";
import { useAccount } from "@/lib/use-account";
import { OPERATOR_PLAN_CODE } from "@/lib/operator-plan";
import { buildLabels, orderLabelsByCutLayout, labelSvg, labelsHtml, DEFAULT_LABEL_SIZE, DEFAULT_LABEL_SIZES, normalizeLabelSizes, LABEL_ELEMENTS, LABEL_FIELDS, type LabelElement, type LabelField, type LabelSizesConfig } from "@/lib/cnc/labels";
import { downloadBlob } from "@/lib/cnc/exporters";

export const Route = createFileRoute("/_authenticated/etiquetas")({
  head: () => ({
    meta: [
      { title: "Etiquetas de produção — CNC NEST PRO" },
      {
        name: "description",
        content:
          "Gerador de etiquetas de produção por peça: cliente, projeto, módulo, dimensões, croqui com cotas, fitas de borda e chapa de origem, com impressão em PDF.",
      },
      { property: "og:title", content: "Etiquetas de produção — CNC NEST PRO" },
      {
        property: "og:description",
        content: "Etiquetas de peças MDF no padrão de fábrica, geradas a partir do nesting e exportáveis em PDF.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: EtiquetasPage,
});

const PRESETS: { label: string; w: number; h: number }[] = [
  { label: "100 x 70 mm (bobina)", w: 100, h: 70 },
  { label: "100 x 50 mm", w: 100, h: 50 },
  { label: "100 x 100 mm", w: 100, h: 100 },
  { label: "80 x 50 mm", w: 80, h: 50 },
];

const FIELD_NAMES: Record<LabelField, string> = {
  client: "Cliente", project: "Projeto", module: "Módulo", piece: "Peça (ID e descrição)",
  dimensions: "Dimensões", sheet: "Chapa de origem", material: "Material", tapes: "Fitas de borda",
  barcode: "Código de barras", qrcode: "QR Code (ID da peça)", company: "Empresa", logo: "Logo", sketch: "Croqui",
};

const ELEMENT_NAMES: Record<LabelElement, string> = {
  client: "Cliente", sheet: "Chapa", instance: "Identificação da peça", project: "Projeto",
  module: "Módulo", piece: "Peça", dimensions: "Dimensões", material: "Material",
  tapes: "Fitas", company: "Empresa", sketch: "Croqui", logo: "Logo", barcode: "Código de barras", qrcode: "QR Code",
};

// Perfil de etiqueta: configuração completa salva no navegador (localStorage).
type LabelProfileConfig = {
  showSketch: boolean;
  company: string;
  widthMm: number;
  heightMm: number;
  layout: "roll" | "a4";
  marginMm: number;
  gapMm: number;
  pageMarginMm: number;
  visibleFields: Partial<Record<LabelField, boolean>>;
  logoDataUrl: string;
  offsets: Partial<Record<LabelElement, { x: number; y: number }>>;
  sizes: LabelSizesConfig;
};

type LabelProfile = { name: string; config: LabelProfileConfig };

const PROFILES_KEY = "cncnestpro.labelProfiles";
const LAST_CONFIG_KEY = "cncnestpro.labelConfig";
const CONFIG_OPEN_KEY = "cncnestpro.labelConfigOpen";

const DEFAULT_CONFIG: LabelProfileConfig = {
  showSketch: true,
  company: "",
  widthMm: DEFAULT_LABEL_SIZE.widthMm,
  heightMm: DEFAULT_LABEL_SIZE.heightMm,
  layout: "roll",
  marginMm: 2,
  gapMm: 2,
  pageMarginMm: 6,
  visibleFields: {},
  logoDataUrl: "",
  offsets: {},
  sizes: DEFAULT_LABEL_SIZES,
};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...(JSON.parse(raw) as T) };
  } catch {
    return fallback;
  }
}

function loadProfiles(): LabelProfile[] {
  try {
    const raw = window.localStorage.getItem(PROFILES_KEY);
    const list = raw ? (JSON.parse(raw) as LabelProfile[]) : [];
    return Array.isArray(list) ? list.filter((p) => p && typeof p.name === "string" && p.config) : [];
  } catch {
    return [];
  }
}

function EtiquetasPage() {
  const { project, pieces, nesting } = useCnc();
  const account=useAccount();
  const isOperator=account.data?.subscription?.plan?.code===OPERATOR_PLAN_CODE&&!account.data?.isPlatformAdmin;
  const [showSketch, setShowSketch] = useState(true);
  const [company, setCompany] = useState("");
  const [filter, setFilter] = useState("");
  const [selectedMaterial, setSelectedMaterial] = useState("");
  const [printOrder, setPrintOrder] = useState<"original" | "layout">("original");
  const [widthMm, setWidthMm] = useState<number>(DEFAULT_LABEL_SIZE.widthMm);
  const [heightMm, setHeightMm] = useState<number>(DEFAULT_LABEL_SIZE.heightMm);
  const [logoDataUrl, setLogoDataUrl] = useState("");

  const [layout, setLayout] = useState<"roll" | "a4">("roll");
  const [marginMm, setMarginMm] = useState(2);
  const [gapMm, setGapMm] = useState(2);
  const [pageMarginMm, setPageMarginMm] = useState(6);
  const [visibleFields, setVisibleFields] = useState<Partial<Record<LabelField, boolean>>>({});
  const [offsets, setOffsets] = useState<Partial<Record<LabelElement, { x: number; y: number }>>>({});
  const [sizes, setSizes] = useState<LabelSizesConfig>({ ...DEFAULT_LABEL_SIZES });
  const [profiles, setProfiles] = useState<LabelProfile[]>([]);
  const [profileName, setProfileName] = useState("");
  const [configOpen, setConfigOpen] = useState(true);

  const currentConfig = (): LabelProfileConfig => ({
    showSketch, company, widthMm, heightMm, layout, marginMm, gapMm, pageMarginMm, visibleFields, logoDataUrl, offsets, sizes,
  });

  const applyConfig = (config: LabelProfileConfig) => {
    const c = { ...DEFAULT_CONFIG, ...config };
    setShowSketch(c.showSketch);
    setCompany(c.company);
    setWidthMm(c.widthMm);
    setHeightMm(c.heightMm);
    setLayout(c.layout);
    setMarginMm(c.marginMm);
    setGapMm(c.gapMm);
    setPageMarginMm(c.pageMarginMm);
    setVisibleFields(c.visibleFields);
    setLogoDataUrl(c.logoDataUrl);
    setOffsets(c.offsets);
    setSizes(normalizeLabelSizes(c.sizes));
  };

  // Restaura a última configuração usada e os perfis salvos (somente no navegador).
  useEffect(() => {
    setProfiles(loadProfiles());
    const saved = readJson<LabelProfileConfig>(LAST_CONFIG_KEY, DEFAULT_CONFIG);
    if (window.localStorage.getItem(LAST_CONFIG_KEY)) applyConfig(saved);
    const savedOpen = window.localStorage.getItem(CONFIG_OPEN_KEY);
    if (savedOpen !== null) setConfigOpen(savedOpen === "1");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    window.localStorage.setItem(CONFIG_OPEN_KEY, configOpen ? "1" : "0");
  }, [configOpen]);

  const saveProfile = () => {
    const name = profileName.trim();
    if (!name) {
      toast.error("Informe um nome para o perfil.");
      return;
    }
    const config = currentConfig();
    const next = [...profiles.filter((p) => p.name !== name), { name, config }];
    setProfiles(next);
    window.localStorage.setItem(PROFILES_KEY, JSON.stringify(next));
    window.localStorage.setItem(LAST_CONFIG_KEY, JSON.stringify(config));
    setProfileName("");
    toast.success(`Perfil "${name}" salvo.`);
  };

  const applyProfile = (profile: LabelProfile) => {
    applyConfig(profile.config);
    window.localStorage.setItem(LAST_CONFIG_KEY, JSON.stringify(profile.config));
    toast.success(`Perfil "${profile.name}" aplicado.`);
  };

  const deleteProfile = (name: string) => {
    const next = profiles.filter((p) => p.name !== name);
    setProfiles(next);
    window.localStorage.setItem(PROFILES_KEY, JSON.stringify(next));
    toast.message(`Perfil "${name}" excluído.`);
  };

  const setOffset = (element: LabelElement, axis: "x" | "y", value: number) => {
    setOffsets((previous) => ({ ...previous, [element]: { x: previous[element]?.x ?? 0, y: previous[element]?.y ?? 0, [axis]: Number.isFinite(value) ? value : 0 } }));
  };
  const resetOffset = (element: LabelElement) => {
    setOffsets((previous) => {
      const next = { ...previous };
      delete next[element];
      return next;
    });
  };

  const clampSize = (value: number, maxMm: number) =>
    Number.isFinite(value) ? Math.min(maxMm, Math.max(2, value)) : null;
  const setSizeField = (part: "logo" | "barcode", field: "w" | "h", value: number) => {
    const clamped = clampSize(value, Math.max(20, widthMm || 0) * 0.6);
    if (clamped === null) return;
    setSizes((prev) => ({ ...prev, [part]: { ...prev[part], [field]: clamped } }));
  };
  const setQrSize = (value: number) => {
    const clamped = clampSize(value, Math.max(20, widthMm || 0) * 0.6);
    if (clamped === null) return;
    setSizes((prev) => ({ ...prev, qrcode: clamped }));
  };

  const labels = useMemo(() => buildLabels(project, pieces, nesting), [project, pieces, nesting]);
  const materialOptions = useMemo(() => [...new Set(labels.map((l) => l.material))].sort((a, b) => a.localeCompare(b, "pt-BR")), [labels]);
  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const ordered = printOrder === "layout" ? orderLabelsByCutLayout(labels, nesting) : labels;
    return ordered.filter((l) =>
      (!selectedMaterial || l.material === selectedMaterial) &&
      (!q || l.piece.toLowerCase().includes(q) ||
        l.module.toLowerCase().includes(q) ||
        l.sheetLabel.toLowerCase().includes(q)),
    );
  }, [labels, nesting, printOrder, filter, selectedMaterial]);

  const options = isOperator
    ? {...DEFAULT_CONFIG, sizes:normalizeLabelSizes(DEFAULT_CONFIG.sizes)}
    : {
    showSketch,
    company: company.trim(),
    widthMm: Math.max(20, widthMm || 0),
    heightMm: Math.max(20, heightMm || 0),
    layout,
    marginMm: Math.min(Math.max(0, marginMm || 0), Math.min(widthMm, heightMm) / 4),
    gapMm: Math.max(0, gapMm || 0),
    pageMarginMm: Math.max(0, pageMarginMm || 0),
    visibleFields,
    logoDataUrl,
    offsets,
    sizes,
  };

  // Guarda a última configuração usada para restaurar na próxima visita.
  useEffect(() => {
    try {
      window.localStorage.setItem(LAST_CONFIG_KEY, JSON.stringify(currentConfig()));
    } catch {
      /* armazenamento cheio ou indisponível — ignora */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showSketch, company, widthMm, heightMm, layout, marginMm, gapMm, pageMarginMm, visibleFields, logoDataUrl, offsets, sizes]);

  const loadLogo = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Selecione uma imagem válida para a logo.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setLogoDataUrl(reader.result);
    };
    reader.onerror = () => toast.error("Não foi possível carregar a logo.");
    reader.readAsDataURL(file);
  };

  const print = () => {
    if (!filtered.length) return;
    const html = labelsHtml(filtered, options);
    const w = window.open("", "_blank");
    if (!w) {
      downloadBlob(html, "ETIQUETAS.html", "text/html;charset=utf-8");
      toast.message("Pop-up bloqueado — arquivo baixado em HTML (imprima como PDF).");
      return;
    }
    w.document.write(html);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 500);
  };


  if (!pieces.length) {
    return (
      <div className="labels-page">
        <PageHeader title="Etiquetas" description="Gerador de etiquetas de produção por peça." />
        <p className="panel p-4 text-sm text-muted-foreground">
          Importe ou cadastre peças para gerar as etiquetas de produção.
        </p>
      </div>
    );
  }

  return (
    <div className="labels-page">
      <PageHeader
        title="Etiquetas de produção"
        actions={
          <>
            <Button variant="outline"
              onClick={() => downloadBlob(labelsHtml(filtered, options), "ETIQUETAS.html", "text/html;charset=utf-8")}
              disabled={!filtered.length}
            >
              <Download className="size-4" /> Baixar HTML
            </Button>
            <Button
              onClick={print}
              disabled={!filtered.length}
            >
              <Printer className="size-4" /> Imprimir / PDF
            </Button>
          </>
        }
      />

      <div className="panel labels-toolbar mb-4 flex flex-wrap items-center gap-4 p-3 text-sm">
        <span className="labels-count inline-flex items-center gap-2 rounded border border-border bg-card px-2 py-1">
          <Tags className="size-4 text-muted-foreground" />
          <span className="num">{filtered.length}</span> etiquetas
        </span>
        {!isOperator&&<label className="flex items-center gap-2">
          Empresa
          <input
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            placeholder="opcional"
            className="w-36 rounded border border-border bg-card px-2 py-1"
          />
        </label>}
        <label className="flex items-center gap-2">
          Filtrar
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="peça, módulo ou chapa"
            className="w-48 rounded border border-border bg-card px-2 py-1"
          />
        </label>
        <label className="flex items-center gap-2">
          Imprimir por material
          <select
            aria-label="Selecionar material para impressão de etiquetas"
            value={selectedMaterial}
            onChange={(e) => setSelectedMaterial(e.target.value)}
            className="max-w-72 rounded border border-border bg-card px-2 py-1"
          >
            <option value="">Todos os materiais</option>
            {materialOptions.map((material) => (
              <option key={material} value={material}>{material} ({labels.filter((l) => l.material === material).length})</option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2">
          Sequência de impressão
          <select aria-label="Sequência de impressão das etiquetas" value={printOrder}
            onChange={(e) => setPrintOrder(e.target.value as "original" | "layout")}
            className="rounded border border-border bg-card px-2 py-1">
            <option value="original">Ordem atual</option>
            <option value="layout" disabled={!nesting}>Layout da chapa (base → topo, esquerda → direita)</option>
          </select>
        </label>
        {printOrder === "layout" && <span className="text-xs text-muted-foreground">Etiquetas na ordem das peças do plano; sobras ao final de cada chapa.</span>}
        {selectedMaterial && <span className="text-xs text-muted-foreground">Somente etiquetas de {selectedMaterial} serão impressas ou baixadas.</span>}
        {!nesting && <span className="text-xs text-warning">Sem nesting — chapa de origem indefinida.</span>}
      </div>

      {!isOperator&&<div className="panel labels-settings mb-4 p-3 text-sm">
        <div className="flex items-center justify-between gap-2">
          <h2 className="tech-label">Configuração da etiqueta</h2>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setConfigOpen((open) => !open)}
            aria-expanded={configOpen}
            aria-controls="label-config-body"
          >
            {configOpen ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
            {configOpen ? "Minimizar" : "Expandir"}
          </Button>
        </div>
        {configOpen && (
        <div id="label-config-body" className="mt-3 flex flex-wrap items-end gap-4">
        <label className="flex flex-col gap-1">
          <span className="tech-label">Predefinição</span>
          <select
            value={`${widthMm}x${heightMm}`}
            onChange={(e) => {
              const p = PRESETS.find((x) => `${x.w}x${x.h}` === e.target.value);
              if (p) {
                setWidthMm(p.w);
                setHeightMm(p.h);
              }
            }}
            className="rounded border border-border bg-card px-2 py-1"
          >
            {!PRESETS.some((p) => p.w === widthMm && p.h === heightMm) && (
              <option value={`${widthMm}x${heightMm}`}>
                Personalizado ({widthMm} x {heightMm} mm)
              </option>
            )}
            {PRESETS.map((p) => (
              <option key={p.label} value={`${p.w}x${p.h}`}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="tech-label">Largura (mm)</span>
          <input
            type="number"
            min={50}
            step="1"
            value={widthMm}
            onChange={(e) => setWidthMm(Number(e.target.value))}
            className="num w-24 rounded border border-border bg-card px-2 py-1"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="tech-label">Altura (mm)</span>
          <input
            type="number"
            min={40}
            step="1"
            value={heightMm}
            onChange={(e) => setHeightMm(Number(e.target.value))}
            className="num w-24 rounded border border-border bg-card px-2 py-1"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="tech-label">Margem interna (mm)</span>
          <input
            type="number"
            min={0}
            max={Math.min(widthMm, heightMm) / 4}
            step="0.5"
            value={marginMm}
            onChange={(e) => setMarginMm(Number(e.target.value))}
            className="num w-24 rounded border border-border bg-card px-2 py-1"
          />
        </label>
        {layout === "a4" && <>
          <label className="flex flex-col gap-1">
            <span className="tech-label">Espaço entre etiquetas (mm)</span>
            <input type="number" min={0} step="0.5" value={gapMm} onChange={(e) => setGapMm(Number(e.target.value))} className="num w-24 rounded border border-border bg-card px-2 py-1" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="tech-label">Margem da folha (mm)</span>
            <input type="number" min={0} step="0.5" value={pageMarginMm} onChange={(e) => setPageMarginMm(Number(e.target.value))} className="num w-24 rounded border border-border bg-card px-2 py-1" />
          </label>
        </>}
        <label className="flex flex-col gap-1">
          <span className="tech-label">Impressão</span>
          <select
            value={layout}
            onChange={(e) => setLayout(e.target.value as "roll" | "a4")}
            className="rounded border border-border bg-card px-2 py-1"
          >
            <option value="roll">Bobina — 1 etiqueta por página</option>
            <option value="a4">Folha A4 — grade</option>
          </select>
        </label>
        <div className="flex flex-col gap-1">
          <span className="tech-label">Logo</span>
          <div className="flex items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded border border-border bg-card px-2 py-1 hover:bg-secondary">
              <ImagePlus className="size-4" />
              {logoDataUrl ? "Trocar logo" : "Carregar logo"}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="sr-only"
                onChange={(e) => loadLogo(e.target.files?.[0])}
              />
            </label>
            {logoDataUrl && (
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => setLogoDataUrl("")}
                aria-label="Remover logo"
                title="Remover logo"
              >
                <Trash2 className="size-4" />
              </Button>
            )}
          </div>
        </div>
        <fieldset className="w-full border-t border-border pt-3">
          <legend className="tech-label">Campos visíveis</legend>
          <div className="grid gap-x-5 gap-y-2 sm:grid-cols-3 xl:grid-cols-4">
            {LABEL_FIELDS.map((field) => (
              <label key={field} className="flex items-center gap-2">
                <input type="checkbox" checked={field === "sketch" ? showSketch : visibleFields[field] !== false}
                  onChange={(e) => field === "sketch" ? setShowSketch(e.target.checked) : setVisibleFields((prev) => ({ ...prev, [field]: e.target.checked }))} />
                {FIELD_NAMES[field]}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="w-full border-t border-border pt-3">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="tech-label">Posição dos elementos · mm</h3>
            <Button type="button" variant="outline" size="sm" onClick={() => setOffsets({})} disabled={!Object.values(offsets).some((offset) => offset?.x || offset?.y)}>
              <RotateCcw className="size-4" /> Restaurar todas
            </Button>
          </div>
          <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2 xl:grid-cols-3">
            {LABEL_ELEMENTS.map((element) => {
              const x = offsets[element]?.x ?? 0;
              const y = offsets[element]?.y ?? 0;
              return (
                <div key={element} className="grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem_2rem] items-center gap-2 border-b border-border py-1.5">
                  <span className="min-w-0 text-xs font-medium">{ELEMENT_NAMES[element]}</span>
                  <label className="flex min-w-0 flex-col gap-0.5 text-[11px] text-muted-foreground">
                    X <input aria-label={`${ELEMENT_NAMES[element]} X (mm)`} type="number" step="0.5" value={x} onChange={(e) => setOffset(element, "x", e.target.valueAsNumber)} className="num w-full rounded border border-border bg-card px-1.5 py-1 text-sm text-foreground" />
                  </label>
                  <label className="flex min-w-0 flex-col gap-0.5 text-[11px] text-muted-foreground">
                    Y <input aria-label={`${ELEMENT_NAMES[element]} Y (mm)`} type="number" step="0.5" value={y} onChange={(e) => setOffset(element, "y", e.target.valueAsNumber)} className="num w-full rounded border border-border bg-card px-1.5 py-1 text-sm text-foreground" />
                  </label>
                  <Button type="button" variant="ghost" size="icon" className="size-8 self-end" onClick={() => resetOffset(element)} disabled={!x && !y} aria-label={`Restaurar posição de ${ELEMENT_NAMES[element]}`} title={`Restaurar ${ELEMENT_NAMES[element]}`}>
                    <RotateCcw className="size-3.5" />
                  </Button>
                </div>
              );
            })}
          </div>
        </div>
        <fieldset className="w-full border-t border-border pt-3">
          <legend className="tech-label">Tamanhos (mm)</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            <label className="flex flex-col gap-1">
              <span className="tech-label">Logo · largura</span>
              <input type="number" min={5} max={Math.round(Math.max(20, widthMm) * 0.6)} step="1" value={sizes.logo.w}
                onChange={(e) => setSizeField("logo", "w", e.target.valueAsNumber)}
                className="num w-20 rounded border border-border bg-card px-2 py-1" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="tech-label">Logo · altura</span>
              <input type="number" min={5} max={Math.round(Math.max(20, widthMm) * 0.6)} step="1" value={sizes.logo.h}
                onChange={(e) => setSizeField("logo", "h", e.target.valueAsNumber)}
                className="num w-20 rounded border border-border bg-card px-2 py-1" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="tech-label">QR Code · lado</span>
              <input type="number" min={5} max={Math.round(Math.max(20, widthMm) * 0.6)} step="1" value={sizes.qrcode}
                onChange={(e) => setQrSize(e.target.valueAsNumber)}
                className="num w-20 rounded border border-border bg-card px-2 py-1" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="tech-label">Código de barras · largura</span>
              <input type="number" min={10} max={Math.round(Math.max(20, widthMm) * 0.6)} step="1" value={sizes.barcode.w}
                onChange={(e) => setSizeField("barcode", "w", e.target.valueAsNumber)}
                className="num w-20 rounded border border-border bg-card px-2 py-1" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="tech-label">Código de barras · altura</span>
              <input type="number" min={4} max={Math.round(Math.max(20, widthMm) * 0.2)} step="1" value={sizes.barcode.h}
                onChange={(e) => setSizeField("barcode", "h", e.target.valueAsNumber)}
                className="num w-20 rounded border border-border bg-card px-2 py-1" />
            </label>
          </div>
        </fieldset>
        <fieldset className="w-full border-t border-border pt-3">
          <legend className="tech-label">Perfis de etiqueta</legend>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              placeholder="Nome do perfil (ex.: Bobina padrão)"
              aria-label="Nome do perfil de etiqueta"
              className="w-56 rounded border border-border bg-card px-2 py-1"
              onKeyDown={(e) => e.key === "Enter" && saveProfile()}
            />
            <Button type="button" variant="outline" size="sm" onClick={saveProfile}>
              <Save className="size-4" /> Salvar perfil
            </Button>
            <span className="text-xs text-muted-foreground">
              Salva dimensões, margens, campos visíveis, posições, logo e empresa. A última configuração usada é restaurada automaticamente.
            </span>
          </div>
          {profiles.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-2">
              {profiles.map((profile) => (
                <li key={profile.name} className="inline-flex items-center gap-1 rounded border border-border bg-card py-1 pl-3 pr-1 text-sm">
                  <span className="font-medium">{profile.name}</span>
                  <Button type="button" variant="ghost" size="sm" className="h-7 px-2" onClick={() => applyProfile(profile)} aria-label={`Aplicar perfil ${profile.name}`}>
                    <Check className="size-3.5" /> Aplicar
                  </Button>
                  <Button type="button" variant="ghost" size="icon" className="size-7" onClick={() => deleteProfile(profile.name)} aria-label={`Excluir perfil ${profile.name}`} title={`Excluir ${profile.name}`}>
                    <Trash2 className="size-3.5" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </fieldset>
        </div>
        )}
      </div>}

      <h2 className="tech-label labels-preview-heading mb-3">Prévia antes da impressão · {filtered.length} etiquetas</h2>
      <div className="labels-preview-grid grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {filtered.slice(0, 60).map((l) => (
          <div
            key={l.key}
            className="technical-print-preview labels-preview-card [&_svg]:block [&_svg]:w-full"
            dangerouslySetInnerHTML={{ __html: labelSvg(l, options) }}
          />
        ))}
      </div>
      {filtered.length > 60 && (
        <p className="mt-3 text-xs text-muted-foreground">
          Pré-visualização limitada a 60 etiquetas — a impressão inclui todas ({filtered.length}).
        </p>
      )}
    </div>
  );
}
