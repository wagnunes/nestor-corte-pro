import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Download, Printer, Scissors, AlertTriangle, FileUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/cnc/AppShell";
import { useCnc } from "@/lib/cnc/store";
import { downloadBlob } from "@/lib/cnc/exporters";
import { optimizeSeccionadora, validateSawSettings, type SawPlan, type SawSettings } from "@/lib/cnc/seccionadora";
import { sawPiecesCsv, sawCutsCsv, sawOffcutsCsv, sawPlanJson, sawPrintHtml } from "@/lib/cnc/seccionadora-export";
import { buildScmIcutPilotXml, inspectScmIcutReference, isScmIcutReferenceFilename, type ScmIcutReference } from "@/lib/cnc/scm-icut";
import { inspectScmIcutCatalog, type IcutCatalog } from "@/lib/cnc/scm-icut-catalog";
import { scmIcutAuditCsv, scmIcutAuditWarnings } from "@/lib/cnc/scm-icut-audit";
import { scmIcutPilotPieceMapCsv } from "@/lib/cnc/scm-icut-piece-map";
import { extractIcutMaterialReference, selectSawPlanForIcutMaterial,
  proposeIcutStudyNominalThickness } from "@/lib/cnc/scm-icut-material";

export const Route = createFileRoute("/_authenticated/seccionadora")({
  head: () => ({ meta: [
    { title: "Seccionadora — Nestor Corte Pro" },
    { name: "description", content: "Otimização guilhotinada em duas etapas, sequência de cortes e exportação documental exclusiva para seccionadoras." },
    { property: "og:title", content: "Seccionadora — Nestor Corte Pro" },
    { property: "og:description", content: "Planos guilhotinados documentais e SCM iCut piloto não homologado, sem execução de máquina." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: SeccionadoraPage,
});

const DEFAULT_KERF = 3.2;
const format = (v: number) => Number(v.toFixed(2)).toLocaleString("pt-BR");
const nice = (v: number) => Number(v.toFixed(1)).toLocaleString("pt-BR");
const safeBase = (v: string) => v.trim().replace(/[<>:"/\\|?*\u0000-\u001F]/g, "-").replace(/\.+$/g, "").slice(0, 60) || "PROJETO";

function SheetPreview({ sheet }: { sheet: SawPlan["sheets"][number] }) {
  return <svg viewBox={`0 0 ${sheet.width} ${sheet.height}`}
    className="max-h-[600px] w-full rounded border border-border bg-muted/20" role="img"
    aria-label={`Plano da chapa ${sheet.index}, ${sheet.items.length} peças e ${sheet.cuts.length} cortes guilhotinados`}>
    <rect x="0" y="0" width={sheet.width} height={sheet.height} fill="#e5d8c2" stroke="#80694b" strokeWidth="4"/>
    {sheet.items.map((p) => {
      const fontSize = Math.max(14, Math.min(p.width, p.height, 50) * 0.35);
      const top = sheet.height - p.y - p.height;
      return <g key={p.instanceId}>
        <rect x={p.x} y={top} width={p.width} height={p.height}
          fill={p.strip % 2 ? "#c3ddcf" : "#b9d6e4"} stroke="#31665e" strokeWidth="2"/>
        {p.width >= 100 && p.height >= 90 && <text x={p.x + p.width / 2} y={top + p.height / 2}
          fontSize={fontSize} textAnchor="middle" fill="#254c45" fontWeight="bold">{p.code}</text>}
      </g>;
    })}
    {sheet.cuts.map((c) => c.axis === "X"
      ? <line key={c.order} x1={c.position} x2={c.position}
          y1={sheet.height - c.to} y2={sheet.height - c.from}
          stroke={c.stage === 1 ? "#a44c25" : "#476c9c"} strokeWidth="2" strokeDasharray="12 7"/>
      : <line key={c.order} y1={sheet.height - c.position} y2={sheet.height - c.position}
          x1={c.from} x2={c.to}
          stroke={c.stage === 1 ? "#a44c25" : "#476c9c"} strokeWidth="2" strokeDasharray="12 7"/>)}
  </svg>;
}

function SeccionadoraPage() {
  const { pieces, project, setProject } = useCnc();
  const saved = project.settings.seccionadora;
  const config: SawSettings = {
    width: saved?.width ?? project.settings.sheet.width,
    height: saved?.height ?? project.settings.sheet.height,
    margin: saved?.margin ?? 0,
    ...(saved?.marginX !== undefined ? { marginX: saved.marginX } : {}),
    ...(saved?.marginY !== undefined ? { marginY: saved.marginY } : {}),
    kerf: saved?.kerf ?? DEFAULT_KERF,
    direction: saved?.direction ?? "AUTO",
    minOffcutSide: saved?.minOffcutSide ?? 300,
  };
  const [generated, setGenerated] = useState<{ signature: string; plan: SawPlan } | null>(null);
  const [active, setActive] = useState(0);
  const [icutReference, setIcutReference] = useState<ScmIcutReference | null>(null);
  const [icutCatalog, setIcutCatalog] = useState<IcutCatalog | null>(null);
  const [icutSource, setIcutSource] = useState("");
  const [icutMaterialIndex, setIcutMaterialIndex] = useState<number | null>(null);
  const [icutReadOnlyReason, setIcutReadOnlyReason] = useState("");
  const [icutReferenceName, setIcutReferenceName] = useState("");
  const [icutProjectCode, setIcutProjectCode] = useState(project.projectRef || "");
  const [icutAcknowledged, setIcutAcknowledged] = useState(false);
  const [icutPilotEligible, setIcutPilotEligible] = useState(false);
  const [icutThicknessConsent, setIcutThicknessConsent] = useState<{
    signature: string; materialCode: string; actual: number; nominal: number;
  } | null>(null);
  const signature = useMemo(() => JSON.stringify({
    projectId: project.id, pieces,
    settings: config, allowRotation: project.settings.allowRotation,
    materialGrainRules: project.settings.materialGrainRules,
    cnc: { sheetOrigin: project.settings.cnc?.sheetOrigin },
  }), [project.id, pieces, config.width, config.height, config.margin, config.kerf,
    config.direction, config.minOffcutSide, config.marginX, config.marginY, project.settings.allowRotation,
    project.settings.materialGrainRules, project.settings.cnc?.sheetOrigin]);
  const stale = !!generated && generated.signature !== signature;
  const plan = generated?.plan ?? null;
  const complete = !!plan && !stale && plan.unplaced.length === 0 &&
    plan.sheets.length > 0 && plan.totalRequested === plan.totalPieces;
  const icutThicknessProposal = plan && icutReference && complete
    ? proposeIcutStudyNominalThickness(plan, icutReference) : null;
  const icutThicknessConfirmed = !!(icutThicknessProposal && icutReference && icutThicknessConsent &&
    icutThicknessConsent.signature === signature &&
    icutThicknessConsent.materialCode === icutReference.materialCode &&
    Math.abs(icutThicknessConsent.actual - icutThicknessProposal.actualThickness) <= 0.011 &&
    Math.abs(icutThicknessConsent.nominal - icutThicknessProposal.nominalThickness) <= 0.011);
  const icutStudyApproval = icutThicknessConfirmed ? icutThicknessProposal! : undefined;
  const invalid = validateSawSettings(config);
  const update = (patch: Partial<SawSettings>) => {
    setIcutThicknessConsent(null);
    setProject({ ...project, settings: {
      ...project.settings, seccionadora: { ...config, ...patch },
    } });
  };
  const run = () => {
    setIcutThicknessConsent(null);
    try {
      if (invalid) throw new Error(invalid);
      const result = optimizeSeccionadora(pieces, project.settings, config);
      setGenerated({ signature, plan: result });
      setActive(0);
      if (result.unplaced.length)
        toast.warning("Otimização parcial. Resolva as peças não posicionadas antes de exportar.");
      else toast.success(`Seccionadora: ${result.totalPieces} peças em ${result.sheets.length} chapas.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha na otimização para seccionadora.");
    }
  };
  const download = (kind: "pieces" | "cuts" | "offcuts" | "json") => {
    if (!complete || !plan) { toast.error("Reprocesse e corrija as peças não posicionadas."); return; }
    try {
      const name = safeBase(project.name) + "_SECCIONADORA";
      const output = kind === "pieces" ? sawPiecesCsv(plan) :
        kind === "cuts" ? sawCutsCsv(plan) :
        kind === "offcuts" ? sawOffcutsCsv(plan) : sawPlanJson(plan);
      downloadBlob(output, `${name}_${kind.toUpperCase()}.${kind === "json" ? "json" : "csv"}`,
        kind === "json" ? "application/json;charset=utf-8" : "text/csv;charset=utf-8");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Falha na exportação."); }
  };
  const print = () => {
    if (!complete || !plan) { toast.error("Finalize e confira o plano antes de imprimir."); return; }
    const windowPrint = window.open("", "_blank");
    if (!windowPrint) { toast.error("Autorize a abertura de pop-ups para gerar o plano imprimível."); return; }
    windowPrint.document.open();
    windowPrint.document.write(sawPrintHtml(plan, project.name));
    windowPrint.document.close();
    windowPrint.focus();
    windowPrint.print();
  };
  // A seleção é EXPLÍCITA: projetos iCut podem conter chapa, espessura e
  // refilos distintos por material. Nunca combinar seções automaticamente.
  const chooseIcutMaterial = (source: string, catalog: IcutCatalog, index: number) => {
    setIcutMaterialIndex(index);
    setIcutReference(null);
    setIcutPilotEligible(false);
    setIcutReadOnlyReason("");
    setIcutAcknowledged(false);
    setIcutThicknessConsent(null);
    const base = (catalog.projectCode.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 34) || "ICUT");
    setIcutProjectCode(base + "_M" + (index + 1) + "_ESTUDO");
    try {
      const selected = catalog.materials[index];
      if (!selected) throw new Error("Material selecionado não encontrado na referência.");
      const unexpected = catalog.unknownCommands
        .filter((code) => (selected.commands[code] ?? 0) > 0);
      if (unexpected.length) throw new Error(
        "Material contém tipos de comando ainda não catalogados: " + unexpected.join(", ") + ".");
      const reference = extractIcutMaterialReference(source, index);
      setIcutReference(reference);
      const safePhases = new Set(["RY", "RX", "RU", "RV", "RS", "X", "Y"]);
      const additional = Object.entries(reference.types)
        .filter(([type, count]) => count > 0 && !safePhases.has(type))
        .map(([type]) => type);
      if (additional.length) {
        setIcutReadOnlyReason("Operações não homologadas neste material: " +
          additional.join(", ") +
          ". O arquivo experimental usa exclusivamente os cortes do novo plano de duas etapas.");
      } else {
        setIcutPilotEligible(true);
      }
    } catch (error) {
      setIcutReadOnlyReason(error instanceof Error ? error.message :
        "Não foi possível extrair a seção selecionada do iCut.");
    }
  };
  const readScmReference = async (file?: File) => {
    if (!file) return;
    setIcutReference(null);
    setIcutPilotEligible(false);
    setIcutCatalog(null);
    setIcutSource("");
    setIcutMaterialIndex(null);
    setIcutThicknessConsent(null);
    setIcutReadOnlyReason("");
    setIcutAcknowledged(false);
    try {
      if (!isScmIcutReferenceFilename(file.name))
        throw new Error("Selecione um arquivo .cutplanning exportado do iCut.");
      if (file.size > 3_000_000) throw new Error("O arquivo de referência excede 3 MB.");
      const source = await file.text();
      const catalog = inspectScmIcutCatalog(source);
      setIcutCatalog(catalog);
      setIcutSource(source); // somente em memória; não persiste nem envia ao servidor
      setIcutReferenceName(file.name);
      const base = (catalog.projectCode.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 39) || "ICUT");
      setIcutProjectCode(base + "_ESTUDO");
      if (catalog.materialCount === 1) chooseIcutMaterial(source, catalog, 0);
      else setIcutReadOnlyReason("Selecione abaixo o material que deseja estudar. Cada seção tem parâmetros próprios.");
      toast.success(`iCut analisado: ${catalog.materialCount} material(is), ${catalog.programCount} programas e ${catalog.cutCount} registros.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível ler o arquivo iCut.");
    }
  };
  const applyScmReference = () => {
    if (!icutReference) return;
    update({
      width: icutReference.width, height: icutReference.length, kerf: icutReference.kerf,
      margin: 0, marginX: icutReference.trimX, marginY: icutReference.trimY, direction: "X",
    });
    setIcutAcknowledged(false);
    toast.message("Parâmetros da referência SCM aplicados. Execute novamente a otimização.");
  };
  const exportScmPilot = () => {
    // O botão permanece clicável após o aceite, inclusive quando a referência
    // contém operações avançadas. Os erros aparecem claramente ao usuário.
    if (!icutReference) {
      toast.error(icutReadOnlyReason || "Selecione um material na referência SCM iCut antes de exportar.");
      return;
    }
    if (!icutAcknowledged) {
      toast.error("Confirme que o arquivo será usado somente para estudo no iCut.");
      return;
    }
    if (!plan) {
      toast.error("Antes de exportar, execute 'Otimizar para seccionadora' para criar o plano de peças.");
      return;
    }
    if (stale) {
      toast.error("O plano está desatualizado. Clique novamente em 'Otimizar para seccionadora'.");
      return;
    }
    if (!complete) {
      toast.error("Há peças não posicionadas ou plano incompleto. Corrija o resultado e reotimize.");
      return;
    }
    try {
      // Comandos avançados da REFERÊNCIA servem para auditoria; nunca são
      // copiados para o XML gerado. O plano novo continua em duas etapas.
      const scopedPlan = selectSawPlanForIcutMaterial(plan, icutReference, icutStudyApproval);
      const xml = buildScmIcutPilotXml(scopedPlan, icutReference, icutProjectCode.trim(),
        {
          allowComplexReferenceForStudy: !icutPilotEligible,
          studyThicknessApproval: icutStudyApproval,
        });
      downloadBlob(xml,
        `PILOTO_NAO_HOMOLOGADO_${safeBase(icutProjectCode)}_${safeBase(icutReference.materialCode)}.cutplanning`,
        "application/xml;charset=utf-8");
      toast.warning("Arquivo piloto gerado. NÃO executar cortes sem homologação no iCut/SCM.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha na validação do piloto SCM iCut.");
    }
  };
  const exportScmPilotPieceMap = () => {
    if (!icutReference || !plan || !complete || stale) {
      toast.error("Carregue o material SCM iCut e gere um plano completo e atualizado.");
      return;
    }
    if (!icutAcknowledged) {
      toast.error("Confirme o uso exclusivo para estudo antes de gerar a rastreabilidade.");
      return;
    }
    try {
      const scopedPlan = selectSawPlanForIcutMaterial(plan, icutReference, icutStudyApproval);
      const code = icutProjectCode.trim();
      const csv = scmIcutPilotPieceMapCsv(scopedPlan, icutReference, code, {
        allowComplexReferenceForStudy: !icutPilotEligible,
        studyThicknessApproval: icutStudyApproval,
      });
      downloadBlob(csv, `PILOTO_NAO_HOMOLOGADO_${safeBase(code)}_${safeBase(icutReference.materialCode)}_MAPA_PECAS.csv`,
        "text/csv;charset=utf-8");
      toast.message("Mapa CSV do arquivo de estudo emitido. Confira os códigos e a ordem com o plano original.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao gerar mapa de peças SCM.");
    }
  };
  const icutPlanCheck = (() => {
    if (!plan || !icutReference || !complete) return null;
    if (stale) return { error: "O plano está desatualizado. Reotimize.", sheets: 0, pieces: 0 };
    try {
      const selected = selectSawPlanForIcutMaterial(plan, icutReference, icutStudyApproval);
      return { error: "", sheets: selected.sheets.length, pieces: selected.totalPieces };
    } catch (error) {
      return { error: error instanceof Error ? error.message : "Material incompatível com o plano.",
        sheets: 0, pieces: 0 };
    }
  })();
  const current = plan?.sheets[active] ?? plan?.sheets[0] ?? null;

  return <div className="space-y-4">
    <PageHeader title="Seccionadora" description="Otimização independente: faixas longitudinais e cortes transversais em duas etapas, respeitando a largura da serra e o veio."/>
    <section className="rounded border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
      <p className="font-semibold"><AlertTriangle className="mr-1 inline-block size-4"/> Saída documental, não programa de máquina</p>
      <p className="mt-1 text-muted-foreground">
        Este módulo não usa o nesting CNC nem altera TAP, F4G ou DXF. As exportações CSV/JSON
        são universais e exigem mapeamento e homologação antes de enviar a uma seccionadora automática.
        Furos, canais e rebaixos não são usinados na seccionadora.
      </p>
    </section>
    <section className="panel space-y-3 p-4" aria-label="Configurações exclusivas da seccionadora">
      <h2 className="text-sm font-semibold">Configurações de corte</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {([
          ["width","Chapa X (mm)",100,10000,1],
          ["height","Chapa Y (mm)",100,10000,1],
          ["kerf","Largura da serra (mm)",0.1,20,0.1],
          ["margin","Pré-refilo padrão (mm)",0,100,0.5],
          ["minOffcutSide","Sobra mínima, lado (mm)",0,2000,10],
        ] as const).map(([field,label,min,max,step]) =>
          <label key={field} className="text-xs text-muted-foreground">{label}
            <input type="number" min={min} max={max} step={step} value={config[field]}
              onChange={(e) => update({ [field]: Number(e.target.value) })}
              className="mt-1 block w-full rounded border border-input bg-background px-2 py-2 text-sm text-foreground"/>
          </label>)}
        <label className="text-xs text-muted-foreground">Orientação das faixas
          <select value={config.direction} onChange={(e) => update({ direction: e.target.value as SawSettings["direction"] })}
            className="mt-1 block w-full rounded border border-input bg-background px-2 py-2 text-sm text-foreground">
            <option value="AUTO">Automático (melhor resultado)</option>
            <option value="X">Faixas no eixo X</option>
            <option value="Y">Faixas no eixo Y</option>
          </select>
        </label>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <label className="text-xs text-muted-foreground">Pré-refilo X (mm)
          <input type="number" min="0" max="100" step="0.1" value={config.marginX ?? config.margin}
            onChange={(e) => update({ marginX: Number(e.target.value) })}
            className="mt-1 block w-full rounded border border-input bg-background px-2 py-2 text-sm text-foreground"/>
        </label>
        <label className="text-xs text-muted-foreground">Pré-refilo Y (mm)
          <input type="number" min="0" max="100" step="0.1" value={config.marginY ?? config.margin}
            onChange={(e) => update({ marginY: Number(e.target.value) })}
            className="mt-1 block w-full rounded border border-input bg-background px-2 py-2 text-sm text-foreground"/>
        </label>
      </div>
      <p className="text-xs text-muted-foreground">
        Pré-refilo: reserva nas quatro bordas da chapa. Deve ser executado antes da sequência de cortes.
        Os grupos de veio são mantidos adjacentes em faixas X, quando possível.
      </p>
      {invalid && <p role="alert" className="text-xs text-destructive">{invalid}</p>}
      <Button onClick={run} disabled={!pieces.length || !!invalid}><Scissors className="size-4"/> Otimizar para seccionadora</Button>
    </section>

    <section className="panel space-y-3 p-4" aria-label="SCM iCut - integração piloto">
      <div>
        <h2 className="text-base font-semibold">SCM iCut — integração piloto .cutplanning</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Importe um exemplo real para conferir versão, material, largura de serra e refilos.
          Depois aplique os parâmetros, reotimize e gere um arquivo XML de estudo para validação
          no software iCut, SEM efetuar cortes. Compatibilidade operacional ainda não homologada.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex cursor-pointer items-center gap-2 rounded border border-border px-3 py-2 text-xs hover:bg-muted">
          <FileUp className="size-4"/> Carregar referência .cutplanning
          <input type="file" accept=".cutplanning,.xml" className="sr-only"
            onChange={(e) => { void readScmReference(e.currentTarget.files?.[0]); e.currentTarget.value = ""; }}/>
        </label>
        {icutReference && <Button size="sm" variant="outline" onClick={applyScmReference}>
          Aplicar parâmetros da referência
        </Button>}
      </div>
      {icutCatalog && icutCatalog.materialCount > 1 && <div className="rounded border border-border bg-secondary/20 p-3">
        <label className="block max-w-xl text-sm font-semibold" htmlFor="icut-material-select">
          Material da referência SCM iCut para esta exportação
        </label>
        <select id="icut-material-select" value={icutMaterialIndex ?? ""}
          onChange={(event) => {
            const index = event.target.value === "" ? null : Number(event.target.value);
            if (index === null) {
              setIcutMaterialIndex(null); setIcutReference(null);
              setIcutPilotEligible(false); setIcutAcknowledged(false);
              setIcutReadOnlyReason("Selecione o material desejado para estudar um plano de cada vez.");
            } else {
              chooseIcutMaterial(icutSource, icutCatalog, index);
            }
          }}
          className="mt-2 w-full max-w-xl rounded border border-input bg-background px-3 py-2 text-sm">
          <option value="">Selecione um material (sem misturar espessuras)</option>
          {icutCatalog.materials.map((m, index) => <option key={index} value={index}>
            {index + 1}. {m.description || m.type} · {format(m.thickness)} mm ·
            {format(m.width)} × {format(m.length)} mm · {m.programCount} programa(s)
          </option>)}
        </select>
        <p className="mt-2 text-xs text-muted-foreground">
          A exportação de estudo inclui somente as chapas com material e espessura equivalentes
          à seção selecionada. Se o plano usar 15,5 mm e a referência exigir 15 mm,
          o Nestor exigirá uma conferência explícita somente para estudo;
          a espessura das peças não será alterada.
        </p>
      </div>}
      {icutCatalog && <div className="space-y-2 rounded border border-border bg-secondary/30 p-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold">Relatório de auditoria (sem comando CNC)</span>
          <Button variant="outline" size="sm" onClick={() => downloadBlob(
            scmIcutAuditCsv(icutCatalog),
            safeBase(icutCatalog.projectCode) + "_SCM_ICUT_AUDITORIA.csv",
            "text/csv;charset=utf-8",
          )}><Download className="size-4"/> Baixar auditoria CSV</Button>
        </div>
        <p className="font-semibold">Análise de referência: {icutReferenceName}</p>
        <p>Versão {icutCatalog.version} · {icutCatalog.materialCount} seção(ões) de material ·
          {icutCatalog.programCount} programas · {icutCatalog.programCopies} cópias de programa ·
          {icutCatalog.cutCount} registros de corte</p>
        <p>Tipos encontrados: {Object.entries(icutCatalog.commands).sort((a,b) => a[0].localeCompare(b[0]))
          .map(([type, count]) => `${type} (${count})`).join(" · ")}</p>
        {!!icutCatalog.cutDataCount && <p>Metadados internos de etiqueta/corte: {icutCatalog.cutDataCount} registro(s). Não convertidos em geometria.</p>}
        <div className="max-h-44 overflow-auto">
          <table className="w-full text-left">
            <thead><tr className="border-b border-border">
              <th className="p-1">Material</th><th className="p-1">Chapa</th>
              <th className="p-1">Esp.</th><th className="p-1">Programas</th><th className="p-1">Registros</th>
              <th className="p-1">Marcadores RY / RX</th>
            </tr></thead>
            <tbody>{icutCatalog.materials.map((m, i) => <tr key={i} className="border-b border-border/50">
              <td className="p-1">{m.description || m.type}</td>
              <td className="p-1">{format(m.width)} × {format(m.length)}</td>
              <td className="p-1">{format(m.thickness)}</td>
              <td className="p-1">{m.programCount}</td><td className="p-1">{m.cutCount}</td>
              <td className="p-1">{m.refilosX.join(", ") || "—"} / {m.refilosY.join(", ") || "—"}</td>
            </tr>)}</tbody>
          </table>
        </div>
        {scmIcutAuditWarnings(icutCatalog).map((warning, i) =>
          <p key={i} className="rounded border border-amber-500/30 p-2 text-amber-700 dark:text-amber-300">
            {warning}
          </p>)}
        {icutReadOnlyReason && <p role="status" className="rounded border border-amber-500/40 p-2 text-amber-700 dark:text-amber-300">
          Atenção na referência SCM iCut: {icutReadOnlyReason}
        </p>}
        <p className="text-muted-foreground">
          Os comandos avançados P/RP, U/V/S e variantes * são inventariados, mas sua
          semântica de máquina ainda não foi homologada.
        </p>
      </div>}
      {icutReference && <div className="rounded border border-border bg-secondary/30 p-3 text-xs">
        <p className="font-semibold">{icutReferenceName} · Projeto {icutReference.projectCode}</p>
        <p className="mt-1">Material: {icutReference.description} · código {icutReference.materialCode}</p>
        <p>Chapa: {format(icutReference.width)} × {format(icutReference.length)} mm · espessura {format(icutReference.thickness)} mm</p>
        <p>RY (refilo X): {format(icutReference.trimX)} mm · RX (refilo Y): {format(icutReference.trimY)} mm · RU/RV/RS: {format(icutReference.kerf)} mm</p>
        <p>Versão do XML: {icutReference.version} · {icutReference.programCount} programas · {icutReference.cutCount} registros</p>
        <p className="mt-1 text-muted-foreground">
          A interpretação dos comandos foi inferida do exemplar. Programas complexos U/V/S não são gerados neste piloto.
        </p>
      </div>}
      {icutCatalog && <>
        {icutPlanCheck && (icutPlanCheck.error
          ? <p role="alert" className="rounded border border-amber-500/40 bg-amber-500/5 p-3 text-xs text-amber-700 dark:text-amber-300">
              Plano incompatível com o material da referência: {icutPlanCheck.error}
            </p>
          : <p role="status" className="rounded border border-border p-3 text-xs">
              Exportação parcial de estudo: {icutPlanCheck.pieces} peça(s) em {icutPlanCheck.sheets} chapa(s)
              do material selecionado. As demais chapas do plano não entrarão neste arquivo.
            </p>)}
        {icutThicknessProposal && <label className="block rounded border border-amber-500/50 bg-amber-500/5 p-3 text-xs">
          <span className="flex items-start gap-2">
            <input type="checkbox" className="mt-0.5" checked={icutThicknessConfirmed}
              onChange={(event) => setIcutThicknessConsent(event.target.checked && icutReference ? {
                signature, materialCode: icutReference.materialCode,
                actual: icutThicknessProposal.actualThickness,
                nominal: icutThicknessProposal.nominalThickness,
              } : null)}/>
            <span>
              <strong>Somente estudo — confirmar diferença entre espessura cadastrada e nominal.</strong>
              O plano contém {format(icutThicknessProposal.actualThickness)} mm,
              enquanto o arquivo iCut declara {format(icutThicknessProposal.nominalThickness)} mm.
              Confirme apenas após verificar a espessura física da chapa e garantir que
              o cadastro nominal de {format(icutThicknessProposal.nominalThickness)} mm
              é intencional. O XML de estudo indicará a espessura nominal, mas
              as peças originais permanecerão inalteradas. Não use esse arquivo para fabricar.
            </span>
          </span>
        </label>}
        <label className="block max-w-sm text-xs text-muted-foreground">
          Código do novo projeto iCut (não reutilizar códigos já ativos na máquina)
          <input value={icutProjectCode} onChange={(e) => { setIcutProjectCode(e.target.value); setIcutAcknowledged(false); }}
            className="mt-1 block w-full rounded border border-input bg-background px-2 py-2 text-sm text-foreground"/>
        </label>
        <label className="flex items-start gap-2 text-xs">
          <input type="checkbox" className="mt-0.5" checked={icutAcknowledged}
            onChange={(e) => setIcutAcknowledged(e.target.checked)}/>
          <span>Confirmo que o .cutplanning gerado é somente PILOTO NÃO HOMOLOGADO.
            Será conferido no iCut/SCM em simulação por técnico responsável,
            sem acionamento automático ou corte de material.</span>
        </label>
        <Button size="sm" variant="outline" onClick={exportScmPilot}
          title="Clique para gerar o arquivo de estudo ou consultar o que ainda precisa ser corrigido">
          <Download className="size-4"/> Exportar .cutplanning de estudo (SCM iCut)
        </Button>
        <Button size="sm" variant="outline" onClick={exportScmPilotPieceMap}
          title="Mapa documental das peças em cada comando X do XML piloto, sem comandos de máquina">
          <Download className="size-4"/> Baixar mapa de peças do estudo (CSV)
        </Button>
        <p className="text-xs text-muted-foreground">
          O .cutplanning experimental não contém códigos individuais das peças.
          Baixe também o mapa CSV: ele relaciona os IDs do Nestor aos comandos X
          emitidos neste estudo. A sequência não está homologada no iCut.
        </p>
        {!icutAcknowledged && <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
          Marque a confirmação acima para autorizar a geração do arquivo de estudo.
          O botão está disponível para indicar pendências, mas não exporta sem seu aceite.
        </p>}
        {!complete && <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
          Para concluir a exportação, gere um plano de seccionadora atualizado, com todas as peças posicionadas.
          O botão permite verificar a pendência ao clicar.
        </p>}
        {icutReference && !icutPilotEligible && <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
          A referência selecionada possui etapas adicionais. O estudo usará somente seus parâmetros
          técnicos; os comandos avançados não serão reproduzidos nem considerados homologados.
        </p>}
      </>}
      {!icutCatalog && <p className="text-xs text-muted-foreground">
        Nenhum arquivo de referência foi carregado nesta sessão. Exportação SCM bloqueada.
      </p>}
      <p className="text-xs text-amber-700 dark:text-amber-300">
        Não copie diretamente para a pasta Projects da máquina sem homologação.
        A exportação do Nestor continua independente dos arquivos TAP, F4G e DXF CNC.
      </p>
    </section>
    {plan && <section className="panel space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Resultado da seccionadora</h2>
        {stale && <span role="alert" className="rounded bg-amber-500/10 px-2 py-1 text-xs text-amber-600">
          Configurações ou peças alteradas — reprocesse antes de exportar.
        </span>}
      </div>
      <div className="grid gap-2 sm:grid-cols-4">
        {[
          ["Peças", `${plan.totalPieces} / ${plan.totalRequested}`],
          ["Chapas", String(plan.sheets.length)],
          ["Aproveitamento", nice(plan.utilization) + "%"],
          ["Não posicionadas", String(plan.unplaced.reduce((n, p) => n + p.quantity, 0))],
        ].map(([label,value]) => <div key={label} className="rounded border border-border bg-secondary/50 p-3">
          <p className="text-xs text-muted-foreground">{label}</p><strong className="text-xl">{value}</strong>
        </div>)}
      </div>
      {plan.warnings.map((warning, i) =>
        <p key={i} className="rounded border border-amber-500/30 bg-amber-500/5 p-2 text-xs text-amber-700 dark:text-amber-300">{warning}</p>)}
      {!!plan.unplaced.length && <div role="alert" className="rounded border border-destructive/50 p-3">
        <h3 className="text-sm font-semibold text-destructive">Peças não posicionadas — exportação bloqueada</h3>
        <ul className="mt-2 max-h-40 space-y-1 overflow-auto text-xs">
          {plan.unplaced.slice(0, 80).map((u, i) =>
            <li key={i}><strong>{u.code}</strong> ({u.quantity} un.): {u.reason}</li>)}
        </ul>
      </div>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={!complete} onClick={() => download("pieces")}><Download className="size-4"/> Peças CSV</Button>
        <Button size="sm" variant="outline" disabled={!complete} onClick={() => download("cuts")}><Download className="size-4"/> Sequência CSV</Button>
        <Button size="sm" variant="outline" disabled={!complete} onClick={() => download("offcuts")}><Download className="size-4"/> Sobras CSV</Button>
        <Button size="sm" variant="outline" disabled={!complete} onClick={() => download("json")}><Download className="size-4"/> Plano JSON</Button>
        <Button size="sm" disabled={!complete} onClick={print}><Printer className="size-4"/> Imprimir / salvar PDF</Button>
      </div>
      {current && <>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs font-semibold" htmlFor="saw-sheet">Chapa:</label>
          <select id="saw-sheet" value={current.index}
            onChange={(e) => setActive(plan.sheets.findIndex((s) => s.index === Number(e.target.value)))}
            className="rounded border border-input bg-background px-2 py-1 text-xs">
            {plan.sheets.map((s) => <option value={s.index} key={s.index}>
              {s.index}. {s.material} · {s.thickness} mm · {s.items.length} peças
            </option>)}
          </select>
          <span className="text-xs text-muted-foreground">
            {current.strips.length} faixas · {current.cuts.length} cortes · {nice(current.utilization)}% de aproveitamento
          </span>
        </div>
        <SheetPreview sheet={current}/>
        <p className="text-xs text-muted-foreground">
          Linhas tracejadas laranjas: separação das faixas (etapa 1).
          Linhas azuis: cortes transversais dentro das faixas (etapa 2).
          Coordenadas absolutas em mm, origem inferior esquerda.
        </p>
        <div className="grid gap-4 xl:grid-cols-2">
          <div className="max-h-80 overflow-auto">
            <h3 className="mb-2 text-sm font-semibold">Peças da chapa</h3>
            <table className="w-full text-left text-xs"><thead><tr className="border-b border-border">
              {["Faixa","Código","Dimensões (mm)","Rotação"].map((h) => <th key={h} className="p-2">{h}</th>)}
            </tr></thead><tbody>{current.strips.flatMap((strip) =>
              strip.items.map((p) => <tr key={p.instanceId} className="border-b border-border/60">
                <td className="p-2">{strip.index}</td><td className="p-2">{p.code}</td>
                <td className="p-2">{format(p.width)} × {format(p.height)}</td><td className="p-2">{p.rotation}°</td>
              </tr>))}</tbody></table>
          </div>
          <div className="max-h-80 overflow-auto">
            <h3 className="mb-2 text-sm font-semibold">Sequência física de cortes</h3>
            <table className="w-full text-left text-xs"><thead><tr className="border-b border-border">
              {["Ordem","Etapa","Eixo","Coordenada","Faixa"].map((h) => <th key={h} className="p-2">{h}</th>)}
            </tr></thead><tbody>{current.cuts.map((cut) => <tr key={cut.order} className="border-b border-border/60">
              <td className="p-2">{cut.order}</td><td className="p-2">{cut.stage}</td>
              <td className="p-2">{cut.axis}</td><td className="p-2">{format(cut.position)} mm</td>
              <td className="p-2">{cut.strip ?? "Geral"}</td>
            </tr>)}</tbody></table>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Sobras retangulares aproveitáveis nesta chapa: {current.offcuts.length ?
          current.offcuts.map((o) => `${format(o.width)} × ${format(o.height)} mm`).join(" · ") : "nenhuma acima do limite configurado"}.
        </p>
      </>}
    </section>}
    {!pieces.length && <p className="rounded border border-border p-4 text-sm text-muted-foreground">
      Importe primeiro as peças em <strong>Peças</strong>. Este módulo utiliza os mesmos códigos, materiais e quantidades,
      mas mantém o plano da seccionadora separado dos arquivos CNC.
    </p>}
  </div>;
}
