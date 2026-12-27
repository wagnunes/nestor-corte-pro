import { autoToolForLayer, layerHoleDiameter, hole35Candidates, resolveHole35Tool } from "@/lib/cnc/cnc/tool-manager";
import { createFileRoute } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { customBrandLogo, ensureBrandProfiles, fetchMachineBrands, type MachineBrand } from "@/lib/cnc/machine-brands";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Copy, Crosshair, Download, Layers, Plus, Printer, Ruler, Save, Settings2, TextCursorInput, Trash2, TrendingUp, Upload, Wrench } from "lucide-react";
import {openPieceEditor,useCnc} from "@/lib/cnc/store";
import { downloadBlob } from "@/lib/cnc/exporters";
import { buildFormat4ProfitH100Complete, format4ProfitH100Zip } from "@/lib/cnc/format4-f4g";
import { auditFormat4ThroughStudy } from "@/lib/cnc/format4-through-study";
import { parseFormat4F4NestResult } from "@/lib/cnc/format4-f4nest-result";
import type {Format4XlsxDimensionMode} from "@/lib/cnc/format4-dimensions";
import { selectFormat4FaceAHoles } from "@/lib/cnc/format4-face-a-holes";
import {inspectFormat4Through3mmSample, reviewFormat4FaceAThrough3mm, type Format4Through3mmSample} from "@/lib/cnc/format4-through-3mm-evidence";
import type {Format4Through3mmPilotSetup} from "@/lib/cnc/format4-through-3mm-pilot";
import { crosscheckFormat4RhexFaces } from "@/lib/cnc/format4-rhex-crosscheck";
import { reviewFormat4Drilling, format4DrillFindingCounts } from "@/lib/cnc/format4-drill-validator";
import { FORMAT4_DRILL_REFERENCE } from "@/lib/cnc/format4-drill-reference";
import { resolveFormat4G81Tool } from "@/lib/cnc/format4-tool-resolver";
import { applyF4gFaceDecisions, f4gUnknownFaceCandidates, f4gFaceReviewStats, type F4gFaceDecisions } from "@/lib/cnc/format4-face-review";
import { format4NestorChannelPreflight } from "@/lib/cnc/format4-channel-preflight";
import { estimateMachining, formatDuration, preflightChecks, preflightStatus } from "@/lib/cnc/cnc/preflight";
import { validateNestingClearances } from "@/lib/cnc/nesting-validation";
import { evaluateManufacturingGate } from "@/lib/cnc/manufacturing-gate";
import { isRaizenVBit, isRhexVBitBevel, RAIZEN_VBIT } from "@/lib/cnc/rhex-vbit-bevel";
import { buildAllTapsZip, cncSettingsOf, exportSheetTap, postUsesNegativeCoords, type SheetTapResult } from "@/lib/cnc/cnc/cnc-exporter";
import { CNC_OP_KINDS, CNC_OP_LABELS, type CncSettings, type CncTool } from "@/lib/cnc/cnc/types";
import { SHEET_ORIGIN_LABELS, type SheetOrigin } from "@/lib/cnc/coordinates";
import { buildHoleLayerMap, layerNameForOperation, OFFCUT_LAYER } from "@/lib/cnc/dxf";
import { applyProfile, clearProfileSettings, fillProfile, loadProfiles, markBuiltinDeleted, PROFILES_PULLED_EVENT, profileFromSettings, renameProfile, saveProfiles, type MachineProfile } from "@/lib/cnc/cnc/profiles";
import { profileBrand } from "@/lib/cnc/cnc/profile-brand";
import { mergeTools, parseVtdb } from "@/lib/cnc/cnc/vtdb-import";
import { parseVectricPp } from "@/lib/cnc/cnc/vectric-pp";
import { BUILTIN_POSTS, TURBO_DUO_POST_ID, builtinPost } from "@/lib/cnc/cnc/builtin-posts";
import {analyzeNk280bDrillProximity} from "@/lib/cnc/cnc/nk280b-drill-proximity";
import { cn } from "@/lib/utils";
import { ToolpathSimulation } from "@/components/cnc/ToolpathSimulation";
import { SheetExportStatusSelect } from "@/components/cnc/SheetExportStatusSelect";
import { TapExportBlockers } from "@/components/cnc/TapExportBlockers";
import { sheetExportStatus } from "@/lib/cnc/cnc/sheet-export-status";
import { ToolPresetsPanel } from "@/components/cnc/ToolPresetsPanel";
import raizenLogo from "@/assets/logo-raizen.png.asset.json";
import machLogo from "@/assets/logo-mach.png.asset.json";
import etoolsLogo from "@/assets/logo-etools.png.asset.json";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { createOffcuts } from "@/lib/offcuts.functions";
import { detectOffcuts } from "@/lib/cnc/offcuts";
import { filterGeneratedOffcuts } from "@/lib/cnc/offcut-generation";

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

const ACTIVE_PROFILE_KEY = "cnc-active-profile";
const num = (v: string) => (v.trim() === "" ? NaN : Number(v.replace(",", ".")));
const profileLogo = (profile: MachineProfile, brands: MachineBrand[] = []) => {
  const custom = customBrandLogo(profile, brands);
  if (custom) return custom;
  const brand = profileBrand(profile.name, profile.settings.machineName);
  return brand === "raizen" ? raizenLogo.url : brand === "mach" ? machLogo.url : brand === "etools" ? etoolsLogo.url : null;
};

function CncPage() {
  const { nesting, nestingStale, pieces, project, setProject, currentProjectId, audit, ocrReport,validation } = useCnc();
  const createOffcutsFn = useServerFn(createOffcuts);
  const queryClient = useQueryClient();
  const savedOffcutsFor = useRef<{ nesting:unknown; savedKeys:Set<string> }|null>(null);
  /** Salva somente novas sobras permitidas pela seleção por material do Nesting.
   * Esta configuração não muda o plano CNC nem as sobras existentes no estoque.
   */
  const autoSaveOffcuts = async () => {
    if (!nesting || nestingStale) return;
    const alreadySaved=savedOffcutsFor.current?.nesting===nesting
      ? savedOffcutsFor.current.savedKeys : new Set<string>();
    const detected = filterGeneratedOffcuts(
      detectOffcuts(nesting.sheets, project.settings.sheet, { pieces: new Map(pieces.map((p) => [p.id, p])), settings: project.settings }),project.settings,nesting.sheets,
    ).filter(d=>!alreadySaved.has(d.key));
    if (!detected.length) {
      toast.info(project.settings.offcutGeneration?.mode==="none"
        ? "Geração de novas sobras desativada neste projeto."
        : "Nenhuma nova sobra autorizada para salvar neste nesting.");
      return;
    }
    const valid = detected
      .map((d) => {
        const material = (d.material ?? project.settings.sheet.material ?? "").trim();
        const th = d.thickness ?? Number(project.settings.sheet.thickness);
        return { d, material, thickness: Number.isFinite(th) && th > 0 ? th : null };
      })
      .filter((it) => it.material && it.thickness !== null);
    const items=valid.map(it=>({
      material: it.material,
      thickness: it.thickness!,
      width: it.d.width,
      height: it.d.height,
      source: "auto" as const,
      notes: `Chapa ${it.d.sheetIndex} · X ${Math.round(it.d.x)} / Y ${Math.round(it.d.y)}`,
      originProjectId: currentProjectId,
    }));
    const skipped=detected.length-items.length;
    if(skipped>0)toast.warning(`${skipped} sobra(s) ignorada(s) por falta de material ou espessura.`);
    if(!items.length)return;
    try {
      await createOffcutsFn({ data: { items, sizeSettings: project.settings.sheet } });
      savedOffcutsFor.current={
        nesting,
        savedKeys:new Set([...alreadySaved,...valid.map(it=>it.d.key)]),
      };
      await queryClient.invalidateQueries({queryKey:["offcuts"]});
      toast.success(`${items.length} sobra(s) salva(s) no estoque.`);
    }catch(e){
      toast.error(e instanceof Error ? `Sobras não salvas: ${e.message}` : "Falha ao salvar sobras");
    }
  };
  const cnc = cncSettingsOf(project.settings);
  // Decisões apenas da exportação atual, NÃO alteram dados nem a produção.
  const [f4gFaceDecisions,setF4gFaceDecisions] = useState<F4gFaceDecisions>({});
  const [f4gDialogOpen, setF4gDialogOpen] = useState(false);
  const [f4gXlsxDimensionMode,setF4gXlsxDimensionMode]=useState<Format4XlsxDimensionMode>("EXACT_MM");
  const [f4gThrough3mmSample,setF4gThrough3mmSample] = useState<Format4Through3mmSample|null>(null);
  const [f4nestResult,setF4nestResult] = useState<{filename:string;xml:string;sheets:number;placements:number}|null>(null);
  const [f4gThrough3mmPilot,setF4gThrough3mmPilot]=useState<Format4Through3mmPilotSetup>({
    toolId:"",position:"V104",usableLengthMm:null,lanceLengthMm:null,
    extraDepthMm:null,workingRpm:null,workingFeedMmMin:null,
    g81Modifier:null,topSurfaceZConfirmed:false,g81ForThroughConfirmed:false,
  });
  const changeThrough3Number=(key:"usableLengthMm"|"lanceLengthMm"|"extraDepthMm"|
    "workingRpm"|"workingFeedMmMin",value:string)=>{
    setF4gThrough3mmPilot(prev=>({...prev,[key]:value.trim()===""?null:Number(value)}));
  };
  const [f4gRhexReference,setF4gRhexReference] = useState<{data:unknown;filename:string}|null>(null);

  const f4gRhexCrosscheck=useMemo(()=>f4gRhexReference
    ? crosscheckFormat4RhexFaces(pieces,f4gRhexReference.data,f4gRhexReference.filename)
    : null,[pieces,f4gRhexReference]);
  const f4gExportPieces=f4gRhexCrosscheck?.pieces ?? pieces;
  const f4gUnknownFaces=useMemo(()=>f4gUnknownFaceCandidates(pieces),[pieces]);
  const f4gFaceStats=useMemo(()=>f4gFaceReviewStats(pieces,f4gFaceDecisions),
    [pieces,f4gFaceDecisions]);
  const f4gReviewedPieces=useMemo(()=>applyF4gFaceDecisions(f4gExportPieces,f4gFaceDecisions),
    [f4gExportPieces,f4gFaceDecisions]);
  const f4gFaceAScope=useMemo(()=>selectFormat4FaceAHoles(f4gReviewedPieces),[f4gReviewedPieces]);
  const f4gThrough3mmRows=useMemo(()=>reviewFormat4FaceAThrough3mm(f4gFaceAScope.pieces),[f4gFaceAScope]);
  const f4gChannelChecks=useMemo(()=>format4NestorChannelPreflight(pieces),[pieces]);
  const f4gDrillFindings=useMemo(()=>reviewFormat4Drilling(f4gFaceAScope.pieces),[f4gFaceAScope]);
  const f4gDrillStats=useMemo(()=>format4DrillFindingCounts(f4gDrillFindings),[f4gDrillFindings]);
  const f4gToolboxPreflight=useMemo(()=>{
    const rows=f4gFaceAScope.pieces.flatMap(p=>p.operations
      .filter(op=>["HOLE","DRILLING","BLIND_HOLE"].includes(op.type))
      .map(op=>({code:p.code,id:op.id,diameter:op.diameter,
        check:resolveFormat4G81Tool(op,project.felderToolchain)})));
    return {rows, matched:rows.filter(r=>r.check.status==="MATCH").length,
      blocked:rows.filter(r=>r.check.status==="BLOCK").length};
  },[f4gFaceAScope,project.felderToolchain]);

  useEffect(()=>{
    setF4gFaceDecisions({});
    setF4gRhexReference(null);
    setF4gThrough3mmSample(null);
    // O piloto pertence ao lote; não reutilizar Z/UL/S/F ao trocar projeto.
    setF4gThrough3mmPilot({
      toolId:"",position:"V104",usableLengthMm:null,lanceLengthMm:null,
      extraDepthMm:null,workingRpm:null,workingFeedMmMin:null,
      g81Modifier:null,topSurfaceZConfirmed:false,g81ForThroughConfirmed:false,
    });
  },[currentProjectId]);

  const [idx, setIdx] = useState(0);
  const nk280bProximityRadiusMm=cnc.turboDuoSequentialDrilling?.radiusMm??75;
  const [profiles, setProfiles] = useState<MachineProfile[]>(() => loadProfiles());
  const [brands, setBrands] = useState<MachineBrand[]>([]);
  const [brandsReady, setBrandsReady] = useState(false);
  useEffect(() => {
    const reload = () => setProfiles(loadProfiles());
    window.addEventListener(PROFILES_PULLED_EVENT, reload);
    return () => window.removeEventListener(PROFILES_PULLED_EVENT, reload);
  }, []);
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
      .catch(() => {})
      .finally(() => setBrandsReady(true));
  }, []);
  const [activeProfileId, setActiveProfileId] = useState<string | null>(null);
  const setActiveProfile = (id: string | null) => {
    setActiveProfileId(id);
    try {
      if (id) window.localStorage.setItem(ACTIVE_PROFILE_KEY, id);
      else window.localStorage.removeItem(ACTIVE_PROFILE_KEY);
    } catch {}
  };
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
        `Pós "${parsed.name}" importado: saída .${parsed.extension}, ${Object.keys(parsed.blocks).length} blocos reconhecidos.${parsed.blocks["FOOTER"]?.length ? "" : " Sem bloco de encerramento (FOOTER) no arquivo original."} Ele já está ativo.`,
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
    const p = builtinPost(id) ?? cnc.customPosts?.find((x) => x.id === id);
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


  const applyProfileById = (id: string, opts?: { silent?: boolean }) => {
    const p = profiles.find((x) => x.id === id);
    if (!p) return;
    let next = applyProfile(p, cnc);
    // Marca cadastrada com pós-processador associado: registra no projeto e ativa.
    const brand = p.brandId ? brands.find((b) => b.id === p.brandId) : undefined;
    const machPost = !brand?.post_source && profileBrand(p.name, p.settings.machineName) === "mach";
    if (machPost) next = { ...next, activePostId: TURBO_DUO_POST_ID, postProcessor: "TURBO_DUO_DNA_ASPIRE" };
    if (brand?.post_source && brand.post_name) {
      const posts = [...(next.customPosts ?? [])];
      const existing = posts.find((x) => x.name === brand.post_name && x.source === brand.post_source);
      if (existing) {
        next = { ...next, activePostId: existing.id, postProcessor: existing.name };
      } else {
        try {
          const parsed = parseVectricPp(brand.post_source);
          const postId = `pp-brand-${brand.id}`;
          const withoutOld = posts.filter((x) => x.id !== postId);
          next = {
            ...next,
            customPosts: [...withoutOld, { id: postId, name: parsed.name, extension: parsed.extension, source: brand.post_source }],
            activePostId: postId,
            postProcessor: parsed.name,
          };
        } catch {
          toast.error(`O pós-processador salvo na marca "${brand.name}" é inválido. Corrija na tela Máquinas.`);
        }
      }
    }
    setProject({ ...project, settings: { ...project.settings, cnc: next } });
    setActiveProfile(id);
    if (!opts?.silent) {
      toast.success(`Perfil "${p.name}" selecionado — alterações salvas automaticamente.${brand?.post_name ? ` Pós "${brand.post_name}" ativado.` : machPost ? " Pós TURBO_DUO_DNA_ASPIRE ativado." : ""}`);
    }
  };

  // Restaura a máquina selecionada anteriormente (persistida no navegador),
  // aguardando a mesclagem dos perfis de marcas para validar o ID.
  const restoredProfileRef = useRef(false);
  useEffect(() => {
    if (restoredProfileRef.current) return;
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(ACTIVE_PROFILE_KEY);
    } catch {}
    if (!saved) {
      restoredProfileRef.current = true;
      return;
    }
    if (profiles.some((p) => p.id === saved)) {
      restoredProfileRef.current = true;
      applyProfileById(saved, { silent: true });
      return;
    }
    if (brandsReady) {
      restoredProfileRef.current = true;
      try {
        window.localStorage.removeItem(ACTIVE_PROFILE_KEY);
      } catch {}
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profiles, brandsReady]);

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

  const deleteProfile = (id: string) => {
    const target = profiles.find((p) => p.id === id);
    if (!target) return;
    // Perfis de marcas cadastradas (tela Máquinas): só limpa a configuração —
    // a exclusão definitiva é feita na tela Máquinas, removendo o perfil da marca.
    if (target.brandId) {
      const next = profiles.map((p) => (p.id === id ? clearProfileSettings(p) : p));
      setProfiles(next);
      saveProfiles(next);
      if (activeProfileId === id) setActiveProfile(null);
      toast.success(`Configuração de "${target.name}" limpa. O perfil permanece disponível.`);
      return;
    }
    // Perfis fixos de código e perfis comuns: exclusão definitiva, sem recriação.
    if (!window.confirm(`Excluir o perfil "${target.name}"? Essa ação não pode ser desfeita.`)) return;
    markBuiltinDeleted(id);
    const next = profiles.filter((p) => p.id !== id);
    setProfiles(next);
    saveProfiles(next);
    if (activeProfileId === id) setActiveProfile(null);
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
    if (id === activeProfileId) {
      save({ sheetOrigin: origin });
      return;
    }
    const next = profiles.map((p) => (p.id === id ? { ...p, settings: { ...p.settings, sheetOrigin: origin } } : p));
    setProfiles(next);
    saveProfiles(next);
    const p = next.find((x) => x.id === id);
    if (p) toast.success(`Ponto zero de "${p.name}": ${SHEET_ORIGIN_LABELS[origin]}. Selecione o perfil para usar no projeto.`);
  };

  const save = (patch: Partial<CncSettings>) => {
    const updated = { ...cnc, ...patch };
    setProject({ ...project, settings: { ...project.settings, cnc: updated } });
    if (activeProfileId && Object.keys(patch).some((key) => key !== "author")) {
      const next = profiles.map((p) => p.id === activeProfileId ? fillProfile(p, updated) : p);
      setProfiles(next);
      saveProfiles(next);
    }
  };

  const results = useMemo<SheetTapResult[]>(
    () => (nesting ? nesting.sheets.map((s) => exportSheetTap(s, pieces, project.settings)) : []),
    [nesting, pieces, project.settings],
  );
  const r = results[Math.min(idx, results.length - 1)];
  const nk280bProximityReview=useMemo(()=>
    cnc.activePostId===TURBO_DUO_POST_ID && r
      ? analyzeNk280bDrillProximity(r.ops,cnc.tools,nk280bProximityRadiusMm)
      : null,[cnc.activePostId,r?.ops,cnc.tools,nk280bProximityRadiusMm]);
  const f4gCustomPendings=useMemo(()=>validation.issues
    .filter(issue=>issue.code==="OP_COORD_MISSING" && !!issue.pieceId && !!issue.operationId)
    .map(issue=>{
      const piece=pieces.find(p=>p.id===issue.pieceId);
      const operation=piece?.operations.find(op=>op.id===issue.operationId);
      return piece&&operation&&operation.type==="CUSTOM"&&operation.metadata["source"]==="f4g"
        ?{issue,piece,operation}:null;
    }).filter((x):x is NonNullable<typeof x>=>x!==null),
    [validation.issues,pieces]);
  const manufacturingGate = useMemo(() => evaluateManufacturingGate({ pieces, settings: project.settings, nesting, nestingStale, audit, ocrBlocked: !!ocrReport?.blocking }), [pieces, project.settings, nesting, nestingStale, audit, ocrReport]);
  const conflictIds = useMemo(
    () => validateNestingClearances(nesting, project.settings.sheet, pieces, project.settings).conflictingInstanceIds,
    [nesting, pieces, project.settings],
  );
  const estimates = useMemo(() => results.map((x) => estimateMachining(x.moves, cnc.tools)), [results, cnc.tools]);
  const lotSeconds = estimates.reduce((a, e) => a + e.seconds, 0);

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
  const activeProfile = activeProfileId ? profiles.find((p) => p.id === activeProfileId) : undefined;
  const exportMachine = activeProfile
    ? { name: activeProfile.name, logo: profileLogo(activeProfile, brands) }
    : { name: "Nenhuma máquina selecionada", logo: null as string | null };
  const [creatingProfile, setCreatingProfile] = useState(false);
  const [newProfileName, setNewProfileName] = useState("");
  const createGeneralProfile = () => {
    const name = newProfileName.trim();
    if (!name) { toast.error("Informe um nome para o perfil."); return; }
    if (profiles.some((p) => p.name.trim().toUpperCase() === name.toUpperCase())) { toast.error(`Já existe um perfil chamado "${name}".`); return; }
    const created = profileFromSettings(name, cnc);
    const next = [...profiles, created];
    setProfiles(next);
    saveProfiles(next);
    setActiveProfile(created.id);
    setCreatingProfile(false);
    setNewProfileName("");
    toast.success(`Perfil "${name}" criado e em uso.`);
  };
  const saveActiveProfile = () => {
    if (!activeProfile) { toast.error("Crie ou selecione um perfil."); return; }
    const next = profiles.map((p) => (p.id === activeProfile.id ? fillProfile(p, cnc) : p));
    setProfiles(next);
    saveProfiles(next);
    toast.success(`Perfil "${activeProfile.name}" salvo.`);
  };

  // O F4G é independente da exportação TAP. Mantemos o mesmo acesso mesmo
  // antes do nesting e oferecemos a revisão técnica apenas sob demanda.
  const f4gToolbarButton = (
    <button type="button" disabled={!pieces.length}
      onClick={() => setF4gDialogOpen(true)}
      aria-haspopup="dialog" aria-label="Baixar F4G (ZIP) e revisar dados de fabricação"
      title="Baixar F4G (ZIP piloto) — revisar faces, brocas e canais"
      className="flex h-8 shrink-0 items-center gap-1.5 rounded border border-border bg-card px-3 text-sm font-medium hover:bg-secondary disabled:opacity-40">
      <Download className="size-4" /> Baixar F4G (ZIP)
    </button>
  );

  return (
    <div className="cnc-page sheet-workspace-page flex min-h-0 flex-col">
      <h1 className="sr-only">Exportar para CNC</h1>
      {/* A revisão técnica permanece acessível, mas não ocupa altura da simulação. */}
      <Dialog open={f4gDialogOpen} onOpenChange={setF4gDialogOpen}>
        <DialogContent className="flex max-h-[88dvh] w-[min(96vw,960px)] max-w-[960px] flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="shrink-0 border-b border-border px-4 py-4 pr-12 sm:px-5">
            <DialogTitle>F4Integrate → FORMAT-4 H100 — exportação completa para revisão</DialogTitle>
            <DialogDescription className="pt-1 text-left">
              Apenas furos da face A (TOP/Upper) são considerados no F4G.
              Furos laterais, da face B ou sem face comprovada são ignorados e listados no ZIP.
              Todas as peças serão incluídas no ZIP. O que tem comando CNC suportado
              fica em F4G/; as demais peças recebem rascunhos sem usinagens ativas em F4G_REVISAO/.
              Os comandos pendentes serão definidos e homologados no F4Integrate.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-3 sm:px-5">
            <div role="note" className="rounded border border-border bg-card px-3 py-2 text-sm">
              <strong>Exportação de 100% das peças para revisão no F4Integrate</strong>
              <p className="mt-1 text-xs text-muted-foreground">
                Nenhuma peça será descartada do pacote por pendências de ferramenta,
                canal, face ou furação. Rascunhos de revisão NÃO contêm movimentos CNC;
                suas operações originais ficam em F4G_TODAS_OPERACOES_REVISAO.csv.
                A homologação de usinagem permanece sob responsabilidade do operador no software Felder.
              </p>
            </div>
            <div className="rounded border border-border bg-card px-3 py-2 text-sm" data-testid="felder-xlsx-dimension-mode">
              <label htmlFor="f4g-dimensoes-planilha" className="font-semibold">
                Precisão da lista Felder (Length / Width)
              </label>
              <select id="f4g-dimensoes-planilha"
                className="mt-2 w-full rounded border border-border bg-background px-2 py-2 text-sm"
                value={f4gXlsxDimensionMode}
                onChange={event=>setF4gXlsxDimensionMode(event.target.value as Format4XlsxDimensionMode)}>
                <option value="EXACT_MM">Exata (recomendado) — decimais iguais ao F4G</option>
                <option value="LEGACY_INTEGER">Compatibilidade Felder antiga — números inteiros</option>
              </select>
              <p className="mt-2 text-xs text-muted-foreground">
                {f4gXlsxDimensionMode==="EXACT_MM"
                  ?"A XLSX e o cabeçalho F4G usam o mesmo comprimento e largura em milímetros (até 3 decimais). Conferir aceitação no F4Integrate antes de executar."
                  :"Modo legado: os valores numéricos da XLSX são truncados para inteiros, como na amostra original; diferenças ficam registradas e destacadas no relatório dimensional."}
                {" "}Os programas F4G e suas coordenadas de usinagem não são arredondados.
              </p>
            </div>
            <details className="rounded border border-border bg-card px-3 py-2 text-sm">
              <summary className="cursor-pointer font-semibold">Auditar resultado do F4Nest (.F4Nres) contra este lote</summary>
              <p className="mt-2 text-xs text-muted-foreground">
                Selecione o XML .F4Nres exportado pelo F4Nest. O ZIP incluirá confronto
                por peça, com destaque para diferenças de espessura, dimensões e rotação.
                Nenhum comando CNC ou dado do projeto será alterado.
              </p>
              <input type="file" accept=".f4nres,.F4Nres,.xml,text/xml,application/xml"
                aria-label="Importar resultado F4Nest F4Nres"
                className="mt-2 block w-full text-xs"
                onChange={async event=>{
                  const file=event.target.files?.[0];
                  if(!file)return;
                  if(file.size>20_000_000){toast.error("F4Nres: arquivo maior que 20 MB");return;}
                  try{
                    const xml=await file.text();
                    const parsed=parseFormat4F4NestResult(xml);
                    setF4nestResult({filename:file.name,xml,
                      sheets:parsed.binCount,placements:parsed.placementCount});
                    toast.success("Resultado F4Nest lido: "+parsed.placementCount+" peça(s) em "+parsed.binCount+" chapa(s).");
                  }catch(error){
                    toast.error(error instanceof Error?error.message:"F4Nres inválido");
                  }
                  event.target.value="";
                }}/>
              {f4nestResult&&<div role="status" className="mt-2 flex items-center justify-between gap-2 text-xs">
                <span>{f4nestResult.filename}: {f4nestResult.placements} peça(s) / {f4nestResult.sheets} chapa(s) — confronto no ZIP</span>
                <Button type="button" variant="outline" size="sm"
                  onClick={()=>setF4nestResult(null)}>Remover</Button>
              </div>}
            </details>
            <div role="status" className="rounded border border-border bg-card px-3 py-2 text-sm">
              <strong>F4Integrate: somente furos da face A (TOP / Upper)</strong>
              <p className="mt-1 text-xs text-muted-foreground">
                {f4gFaceAScope.selectedDrillCount} furo(s) de face A considerados;
                {f4gFaceAScope.ignoredHoles.length} furo(s) de face lateral, face B ou não comprovada ignorados.
                O ZIP incluirá F4G_FUROS_IGNORADOS_FACE_A.csv. Os furos ignorados não bloqueiam a peça;
                furos passantes da face A continuam sujeitos às validações existentes.
              </p>
            </div>
            <details className="rounded border border-border bg-card px-3 py-2 text-sm">
              <summary className="cursor-pointer font-medium">
                Furos passantes Ø3 mm da face A — {f4gThrough3mmRows.length} operação(ões) /
                {new Set(f4gThrough3mmRows.map(r=>r.pieceId)).size} peça(s) pendentes
              </summary>
              <p className="my-2 text-xs text-muted-foreground">
                Configure o piloto Ø3 passante para simulação isolada no F4Integrate.
                A profundidade nominal é apenas uma medida da peça; o Z final
                depende da ultrapassagem e do referencial informados abaixo.
                Nenhuma configuração ou validação física é presumida.
              </p>
              <div className="rounded border border-border bg-background/50 p-3 space-y-2"
                data-testid="pilot-passante-3mm">
                <p className="font-semibold">Configuração de estudo — Ø3 passante (V104)</p>
                <p className="text-xs text-muted-foreground">
                  TD_4 antiga Ø4 usada somente como referência: UL 25 mm, ponta 5 mm,
                  rotação 6000 RPM e avanço 2000 mm/min. Informe os valores da Ø3 sem cópia automática.
                </p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <label className="text-xs">Identificador da broca Ø3
                    <input className="mt-1 w-full rounded border border-border bg-background p-2"
                      placeholder="TD_3 (a confirmar)" value={f4gThrough3mmPilot.toolId}
                      onChange={e=>setF4gThrough3mmPilot(prev=>({...prev,toolId:e.target.value}))}/>
                  </label>
                  {([
                    ["usableLengthMm","UL medida (mm)","Ex.: 25"],
                    ["lanceLengthMm","Ponta LL (mm)","Ex.: 5"],
                    ["extraDepthMm","Ultrapassagem Z (mm)","Informe valor"],
                    ["workingRpm","Rotação S (RPM)","Ex.: 6000"],
                    ["workingFeedMmMin","Avanço F (mm/min)","Ex.: 2000"],
                  ] as const).map(([key,label,placeholder])=>
                    <label className="text-xs" key={key}>{label}
                      <input type="number" min="0" step="any"
                        className="mt-1 w-full rounded border border-border bg-background p-2"
                        placeholder={placeholder}
                        value={f4gThrough3mmPilot[key]??""}
                        onChange={e=>changeThrough3Number(key,e.target.value)}/>
                    </label>)}
                  <label className="text-xs">Modificador G81 de estudo
                    <select className="mt-1 w-full rounded border border-border bg-background p-2"
                      value={f4gThrough3mmPilot.g81Modifier===null?"":String(f4gThrough3mmPilot.g81Modifier)}
                      onChange={e=>setF4gThrough3mmPilot(prev=>({...prev,
                        g81Modifier:e.target.value===""?null:Number(e.target.value)}))}>
                      <option value="">Não definido</option>
                      <option value="0">;0 — hipótese para simular</option>
                    </select>
                  </label>
                </div>
                <label className="flex items-start gap-2 text-xs">
                  <input type="checkbox" className="mt-0.5"
                    checked={f4gThrough3mmPilot.topSurfaceZConfirmed}
                    onChange={e=>setF4gThrough3mmPilot(prev=>({
                      ...prev,topSurfaceZConfirmed:e.target.checked}))}/>
                  Na simulação, assumirei Z0 na face superior; vou conferir origem,
                  sinal e possível colisão com apoios no F4Integrate.
                </label>
                <label className="flex items-start gap-2 text-xs">
                  <input type="checkbox" className="mt-0.5"
                    checked={f4gThrough3mmPilot.g81ForThroughConfirmed}
                    onChange={e=>setF4gThrough3mmPilot(prev=>({
                      ...prev,g81ForThroughConfirmed:e.target.checked}))}/>
                  Reconheço que G81D3;0 é uma hipótese não homologada para passantes
                  e que os programas se destinam somente à simulação.
                </label>
                <p className="text-xs text-warning">
                  Após preencher e confirmar, o ZIP inclui F4G_PASSANTES_3MM_SIMULACAO/.
                  Se faltar informação, somente o diagnóstico CSV é gerado.
                  A lista CNC principal continua separada.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input type="file" accept=".f4g" className="max-w-full text-xs"
                  aria-label="Selecionar F4G original como evidência de furação passante Ø3 mm"
                  onChange={async event=>{
                    const file=event.currentTarget.files?.[0];
                    if(!file)return;
                    if(file.size>1024*1024){
                      setF4gThrough3mmSample(null);
                      toast.error("Amostra F4G acima do limite de 1 MB.");return;
                    }
                    try{
                      const parsed=inspectFormat4Through3mmSample(await file.text(),file.name);
                      setF4gThrough3mmSample(parsed);
                      toast.success(`Amostra ${file.name}: ${parsed.activeG81Count} G81 ativo(s), ${parsed.observedD3Count} comando(s) D3 encontrados. Nenhum comando foi homologado.`);
                    }catch(err){
                      setF4gThrough3mmSample(null);
                      toast.error(err instanceof Error?err.message:"Falha ao ler amostra F4G.");
                    }
                  }}/>
                {f4gThrough3mmSample&&<Button type="button" size="sm" variant="outline"
                  onClick={()=>setF4gThrough3mmSample(null)}>Remover amostra</Button>}
              </div>
              <p role="status" className="mt-2 text-xs text-muted-foreground">
                {f4gThrough3mmSample
                  ? `${f4gThrough3mmSample.filename}: ${f4gThrough3mmSample.activeG81Count} G81 ativo(s), ${f4gThrough3mmSample.observedD3Count} D3; unidades: ${f4gThrough3mmSample.units}. NÃO HOMOLOGADO.`
                  : "Nenhuma amostra F4G original selecionada. Os relatórios de pendências serão gerados mesmo assim."}
              </p>
            </details>
            <details className="rounded border border-border bg-card px-3 py-2 text-sm">
              <summary className="cursor-pointer font-medium">Confronto RHEX opcional (apenas diagnóstico, não necessário para filtrar a face A)</summary>
              <p className="my-1 text-xs text-muted-foreground">
                Compare o RHEX original por ID da peça, dimensões, centro, diâmetro e profundidade.
                Apenas correspondências únicas acrescentam evidência documental LEFT/RIGHT; nenhuma furação lateral será exportada como G81 vertical.
                A comparação não altera o projeto nem as exportações DXF, TAP, PDF ou etiquetas.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <input type="file" accept=".rhex,.json,application/json"
                  aria-label="Selecionar RHEX original para auditoria F4Integrate"
                  className="max-w-full text-xs"
                  onChange={async event=>{
                    const file=event.currentTarget.files?.[0];
                    if(!file)return;
                    if(file.size>20*1024*1024){
                      setF4gRhexReference(null);
                      toast.error("RHEX acima do limite de 20 MB.");return;
                    }
                    try {
                      const data:unknown=JSON.parse(await file.text());
                      const audit=crosscheckFormat4RhexFaces(pieces,data,file.name);
                      if(!audit.referencePartCount || !audit.referenceJobCount)
                        throw new Error("RHEX sem peças ou Jobs válidos para o confronto.");
                      setF4gRhexReference({data,filename:file.name});
                      setF4gFaceDecisions({});
                      toast.success(`Referência RHEX carregada: ${audit.referencePartCount} peça(s), ${audit.referenceJobCount} Jobs. O ZIP registrará o arquivo usado.`);
                    } catch(error) {
                      setF4gRhexReference(null);
                      setF4gFaceDecisions({});
                      toast.error(error instanceof Error?error.message:"Não foi possível ler o arquivo RHEX.");
                    }
                  }}/>
                {f4gRhexReference&&<Button type="button" variant="outline" size="sm"
                  onClick={()=>{setF4gRhexReference(null);setF4gFaceDecisions({});}}>
                  Remover referência
                </Button>}
              </div>

              {f4gRhexCrosscheck&&
                <p role="status" className="mt-2 text-xs font-medium">
                  Referência RHEX selecionada: {f4gRhexCrosscheck.filename} ·
                  {f4gRhexCrosscheck.referencePartCount} peça(s) ·
                  {f4gRhexCrosscheck.referenceJobCount} Jobs
                  ({f4gRhexCrosscheck.referenceLateralJobCount} laterais).
                  A seleção será registrada no ZIP.
                </p>}
              {f4gRhexCrosscheck&&<p className="mt-1 text-xs text-muted-foreground">
                {f4gRhexCrosscheck.filename}: {f4gRhexCrosscheck.matchedOperations} furo(s) laterais identificados
                ({f4gRhexCrosscheck.indexedMatchedOperations} por índice original comprovado),
                {f4gRhexCrosscheck.invalidIndexOperations} com índice inválido,
                {f4gRhexCrosscheck.unmatchedOperations} sem correspondência,
                {f4gRhexCrosscheck.ambiguousOperations} ambíguos.
                Furos laterais e ambiguidades permanecem bloqueados para fabricação.
              </p>}
            </details>
        <details className="rounded border border-border bg-card px-3 py-2 text-sm">
          <summary className="cursor-pointer font-medium">Revisão manual de furos sem face explícita ({f4gFaceStats.pending} pendentes / {f4gFaceStats.total})</summary>
          <p className="my-2 text-xs text-muted-foreground">A face não é deduzida pelo Nestor. Selecione TOP ou BOTTOM SOMENTE após conferir o desenho e a orientação física. A escolha é individual, temporária e não altera o projeto. Furos BOTTOM permanecem bloqueados no F4G piloto.</p>
          <div className="mb-2 flex items-center gap-2 text-xs">
            <span>{f4gFaceStats.top} confirmados TOP · {f4gFaceStats.bottom} confirmados BOTTOM</span>
            <Button size="sm" variant="outline" type="button" disabled={!Object.keys(f4gFaceDecisions).length}
              onClick={()=>setF4gFaceDecisions({})}>Limpar confirmações</Button>
          </div>
          <div className="max-h-72 space-y-2 overflow-y-auto">
            {f4gUnknownFaces.map(candidate=>(
              <div key={candidate.key} className="flex flex-wrap items-center justify-between gap-2 rounded border border-border p-2 text-xs">
                <span className="min-w-0 flex-1">
                  <strong>Peça {candidate.pieceCode}</strong> · Ø{candidate.diameter??"?"} · prof. {candidate.depth??"?"} mm
                  · X{candidate.x??"?"} Y{candidate.y??"?"} · esp. {candidate.thickness??"?"} mm
                  <span className="block break-all text-muted-foreground">Operação {candidate.operationId} · {candidate.pieceName}</span>
                </span>
                <select aria-label={`Face confirmada da peça ${candidate.pieceCode} operação ${candidate.operationId}`}
                  className="rounded border border-border bg-background px-2 py-1"
                  title="Furos com evidência RHEX lateral não podem ser convertidos manualmente para TOP"
                  disabled={f4gRhexCrosscheck?.findings.some(f=>
                    f.pieceId===candidate.pieceId && f.operationId===candidate.operationId
                    && (f.candidateCount>0 || f.status==="INDICE_NAO_COMPROVADO"))??false}
                  value={f4gFaceDecisions[candidate.key]??""}
                  onChange={event=>{
                    const face=event.target.value;
                    setF4gFaceDecisions(prev=>{
                      const next={...prev};
                      if(face==="TOP"||face==="BOTTOM")next[candidate.key]=face;
                      else delete next[candidate.key];
                      return next;
                    });
                  }}>
                  <option value="">Não confirmada</option>
                  <option value="TOP">Conferida: superior (TOP)</option>
                  <option value="BOTTOM">Conferida: inferior (BOTTOM)</option>
                </select>
              </div>
            ))}
            {!f4gUnknownFaces.length && <p className="text-muted-foreground">Não há furos com face desconhecida.</p>}
          </div>
        </details>
        <details className="rounded border border-border bg-card px-3 py-2 text-sm">
          <summary className="cursor-pointer font-medium">
            Compatibilidade F4Toolbox / Outfit — {f4gToolboxPreflight.matched} operação(ões) vinculada(s),
            {f4gToolboxPreflight.blocked} pendente(s)
          </summary>
          <p className="my-2 text-xs text-muted-foreground">
            Catálogo: {project.felderToolchain?.toolboxFilename || "não importado"} ·
            Outfit: {project.felderToolchain?.outfitFilename || "não importado"}.
            {project.felderToolchain?.toolbox
              ? " O exportador utiliza PworkingRPM / WorkingFeed somente quando broca e posição correspondem. Sem correspondência, a peça é bloqueada."
              : " Sem Toolbox, o BLIND Ø3 usa automaticamente a referência da antiga V104 (S6000/F2000); demais furos continuam seguindo as regras do piloto."}
          </p>
          <p className="my-2 text-xs text-warning">
            BLIND Ø3: parâmetros da TD_4 antiga na V104 atribuídos automaticamente
            (S6000, F2000, UL25, LL5) como referência piloto; ferramenta Ø3 física não homologada.
            V105 BD_15: vínculo documental para furos Ø15 parciais piloto.
            Fresas T1004 e canais G231 exigem validação independente.
          </p>
          <div className="max-h-44 space-y-1 overflow-y-auto text-xs">
            {f4gToolboxPreflight.rows.filter(r=>r.check.status!=="MATCH").slice(0,80)
              .map((r,i)=><p key={r.code+"-"+r.id+"-"+i}>
                {r.code} · Ø{r.diameter??"?"} mm · {r.check.reason}
              </p>)}
          </div>
        </details>
        <details className="rounded border border-border bg-card px-3 py-2 text-sm">
          <summary className="cursor-pointer font-medium">
            Verificação das brocas H100 — {f4gDrillStats.blockedOperations} furo(s) com bloqueios, {f4gDrillStats.noLibraryTool} sem broca na biblioteca
          </summary>
          <p className="my-2 text-xs text-muted-foreground">
            Referência de Tools.sqlite e Outfit.sqlite: tipo de broca, diâmetro, comprimento útil UL e posições observadas.
            A referência Z0 e a instalação física NÃO foram homologadas. O relatório histórico é independente do cruzamento Toolbox/Outfit acima.
          </p>
          <p className="mb-2 text-xs">
            {f4gDrillStats.reviewOperations} operação(ões) com avisos de revisão · Z0 validado: {FORMAT4_DRILL_REFERENCE.z0Validated?"sim":"não"}.
          </p>
          <div className="max-h-44 space-y-1 overflow-y-auto text-xs">
            {f4gDrillFindings.filter(i=>i.code!=="Z0_UNVERIFIED").slice(0,80).map((i,idx)=>(
              <p key={i.pieceId+"-"+i.operationId+"-"+i.code+"-"+idx}>
                <strong>{i.pieceCode}</strong> · {i.kind} Ø{i.diameterMm??"?"} × {i.depthMm??"?"} mm · {i.code==="3MM_BLIND_V104_REFERENCIA_HERDADA"?"HERDADO (REFERÊNCIA)":i.severity}: {i.message}
              </p>
            ))}
          </div>
          <Button size="sm" variant="outline" type="button" disabled={!f4gDrillFindings.length}
            onClick={()=>{
              const esc=(v:string)=>'"'+v.replace(/"/g,'""')+'"';
              const rows=["peca;operacao;tipo_broca;face;diametro_mm;profundidade_mm;gravidade;codigo;ferramentas_referencia;posicoes_referencia;observacao",
                ...f4gDrillFindings.map(i=>[
                  i.pieceCode,i.operationId,i.kind,i.face,String(i.diameterMm??""),String(i.depthMm??""),
                  i.severity,i.code,i.referenceToolIds.join(","),i.observedSlots.join(","),i.message,
                ].map(esc).join(";"))];
              downloadBlob(rows.join("\r\n"),"F4G_VERIFICACAO_FURACAO.csv","text/csv;charset=utf-8");
            }}><Download className="size-3"/> Baixar relatório de brocas (CSV)</Button>
        </details>
        <details className="rounded border border-border bg-card px-3 py-2 text-sm">
          <summary className="cursor-pointer font-medium">Triagem de canais Nestor ({f4gChannelChecks.length})</summary>
          <p className="my-2 text-xs text-muted-foreground">
            A largura do rasgo não precisa coincidir com o diâmetro da fresa. Canais e rasgos entram no ZIP para conferência, e G231 original inalterado é preservado. Para canais novos, definir a ferramenta e o percurso no F4Integrate.
          </p>
          <div className="mb-2 text-xs">{f4gChannelChecks.filter(c=>c.status==="CANDIDATO_GEOMETRICO").length} candidato(s) geométrico(s); {f4gChannelChecks.filter(c=>c.status==="REVISAR_FERRAMENTA").length} para revisar ferramenta; {f4gChannelChecks.filter(c=>c.status==="REVISAR_GEOMETRIA").length} para revisar geometria.</div>
          <div className="max-h-48 space-y-1 overflow-y-auto text-xs">
            {f4gChannelChecks.slice(0,80).map(c=><p key={c.pieceId+"-"+c.operationId}>
              <strong>{c.pieceCode}</strong> · {c.operationType} · {c.status} · faixa {c.channelWidthMm ?? "?"} mm · fresa Ø{c.toolDiameterMm ?? "não informada"}: {c.reason}
            </p>)}
          </div>
          <Button size="sm" variant="outline" type="button" disabled={!f4gChannelChecks.length}
            onClick={()=>{
              const esc=(value:string)=>'"'+value.replace(/"/g,'""')+'"';
              const rows=["peca;operacao;tipo;status;motivo;X;Y;largura;altura;profundidade;eixo;comprimento_canal_mm;largura_faixa_mm;diametro_fresa_mm;g231_original_preservado",
                ...f4gChannelChecks.map(c=>[
                  c.pieceCode,c.operationId,c.operationType,c.status,c.reason,
                  c.x??"",c.y??"",c.width??"",c.height??"",c.depth??"",
                  c.axis??"",c.channelLengthMm??"",c.channelWidthMm??"",
                  c.toolDiameterMm??"",c.originalG231Preserved?"SIM":"NAO",
                ].map(v=>esc(String(v))).join(";"))];
              downloadBlob(rows.join("\r\n"),"F4INTEGRATE_TRIAGEM_CANAIS.csv","text/csv;charset=utf-8");
            }}>Baixar triagem de canais (CSV)</Button>
        </details>
          </div>
          <p role="status" className="px-4 py-2 text-xs text-muted-foreground sm:px-5">
            {auditFormat4ThroughStudy(pieces).length} passante(s) liberado(s) para estudo, em todas as faces e diâmetros, sem homologação. NÃO liberados para execução; F4G e XLSX operacionais inalterados.
          </p>
          <DialogFooter className="shrink-0 gap-2 border-t border-border bg-card px-4 py-3 sm:px-5">
            <Button variant="outline" type="button" onClick={() => setF4gDialogOpen(false)}>Cancelar</Button>
        <Button variant="outline" disabled={!pieces.length} onClick={async()=>{
          if(f4gFaceStats.top>0 &&
            !window.confirm(`Confirma que conferiu fisicamente a face SUPERIOR de ${f4gFaceStats.top} furo(s)? As decisões valem apenas para este ZIP piloto, que exige simulação no F4Integrate.`)) return;
          try {
            const format4Project={...project,settings:{...project.settings,
              felderXlsxDimensionMode:f4gXlsxDimensionMode}};
            const result=buildFormat4ProfitH100Complete(format4Project,f4gReviewedPieces);
            if(f4nestResult)result.f4nestResultXml=f4nestResult.xml;
            // Manual face decisions apply to operational copies only.
            result.originalStudyPieces=structuredClone(pieces);
            if(f4gThrough3mmSample)result.through3mmSample=f4gThrough3mmSample;
            if(f4gThrough3mmPilot.toolId.trim()||
              f4gThrough3mmPilot.usableLengthMm!==null||
              f4gThrough3mmPilot.extraDepthMm!==null||
              f4gThrough3mmPilot.workingRpm!==null||
              f4gThrough3mmPilot.workingFeedMmMin!==null||
              f4gThrough3mmPilot.g81Modifier!==null||
              f4gThrough3mmPilot.topSurfaceZConfirmed||
              f4gThrough3mmPilot.g81ForThroughConfirmed)
              result.through3mmPilotSetup=f4gThrough3mmPilot;
            if (f4gRhexCrosscheck){
              result.rhexCrosscheckFindings=f4gRhexCrosscheck.findings;
              result.rhexIndexedProofs=f4gRhexCrosscheck.indexedProofs;
              result.rhexReferenceReceipt=f4gRhexCrosscheck;
            }
            if(!result.programs.length) toast.warning(
              "Nenhum programa CNC completo. Todas as peças estão no pacote de revisão para o F4Integrate.");
            const zip=await format4ProfitH100Zip(result);
            downloadBlob(zip,"F4INTEGRATE_FORMAT4_H100_PILOTO.zip","application/zip");
            toast.success(`Lote exportado: ${result.programs.length} programa(s) piloto e ${result.reviewDrafts?.length??0} rascunho(s) para revisão. Homologue no F4Integrate.`);
          }catch(error){toast.error(error instanceof Error?error.message:"Falha na exportação F4G.");}
        }}>
          <Download className="size-4"/> Exportar todas as peças para F4Integrate (ZIP)
        </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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
              "rounded-t border-b-2 px-3 py-1.5 text-xs font-medium transition-colors",
              tab === key
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <div className={cn("sheet-workspace grid min-h-0 flex-1 gap-3", tab === "configuracoes" && "sheet-workspace-cnc-settings")}>

      {tab === "configuracoes" && (
      <aside className="grid min-w-0 content-start gap-4 pl-1 lg:grid-cols-2 2xl:grid-cols-3" aria-label="Configurações CNC">
        {(() => {
          const logo = activeProfile ? profileLogo(activeProfile, brands) : null;
          const cutTools = cnc.tools.filter((t) => !/broca|drill/i.test(t.description));
          const postLabel = cnc.activePostId
            ? builtinPost(cnc.activePostId)?.label ?? cnc.customPosts?.find((x) => x.id === cnc.activePostId)?.name ?? cnc.postProcessor
            : "RAIZEN SOLID TAF";
          const steps = [
            { ok: !!activeProfile, icon: <Printer className="size-4" />, title: "1 · Máquina", main: activeProfile?.name ?? "Nenhuma selecionada", sub: activeProfile ? `Zero: ${SHEET_ORIGIN_LABELS[cnc.sheetOrigin ?? "bl"]}` : "Nenhum perfil selecionado", logo },
            { ok: cnc.tools.length > 0, icon: <Wrench className="size-4" />, title: "2 · Ferramentas", main: `${cnc.tools.length} ferramentas`, sub: `${cutTools.length} fresas · ${cnc.tools.length - cutTools.length} brocas`, logo: null },
            { ok: !!postLabel, icon: <Settings2 className="size-4" />, title: "3 · Parâmetros", main: postLabel, sub: `Z seguro ${cnc.safeZ} · sobrecorte ${cnc.throughOvercut}`, logo: null },
          ];
          const allOk = steps.every((s) => s.ok) || (!activeProfile && cnc.tools.length > 0);
          return (
            <section className="col-span-full rounded-lg border border-primary/40 bg-gradient-to-r from-primary/10 via-card to-primary/5 p-3" aria-label="Resumo da configuração">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">Configuração completa da produção</h2>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={cn("flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium", allOk ? "bg-primary/15 text-primary" : "bg-destructive/15 text-destructive")}>
                    {allOk ? <CheckCircle2 className="size-3.5" /> : <AlertTriangle className="size-3.5" />}
                    {allOk ? "Pronta para salvar" : "Revise os itens"}
                  </span>
                  {creatingProfile ? (
                    <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); createGeneralProfile(); }}>
                      <input autoFocus className="h-7 w-44 rounded border border-input bg-card px-2 text-xs" placeholder="Nome do perfil" maxLength={120} value={newProfileName} onChange={(e) => setNewProfileName(e.target.value)} />
                      <button type="submit" className="h-7 rounded bg-primary px-2 text-xs font-medium text-primary-foreground hover:opacity-90">Criar</button>
                      <button type="button" className="h-7 rounded border border-border px-2 text-xs hover:bg-secondary" onClick={() => { setCreatingProfile(false); setNewProfileName(""); }}>Cancelar</button>
                    </form>
                  ) : (
                    <button type="button" className="flex h-7 items-center gap-1 rounded border border-border bg-card px-2 text-xs hover:bg-secondary" onClick={() => setCreatingProfile(true)}>
                      <Plus className="size-3.5" /> Criar perfil geral
                    </button>
                  )}
                  <button type="button" disabled={!activeProfile} title={activeProfile ? `Salvar em "${activeProfile.name}"` : "Crie ou selecione um perfil"} className="flex h-7 items-center gap-1 rounded bg-primary px-2 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40" onClick={saveActiveProfile}>
                    <Save className="size-3.5" /> Salvar perfil
                  </button>
                </div>
              </div>
              <div className="flex flex-col gap-2 md:flex-row md:items-stretch">
                {steps.map((s, i) => (
                  <Fragment key={s.title}>
                    <div className={cn("flex min-w-0 flex-1 items-center gap-3 rounded-md border bg-card p-3", s.ok ? "border-primary/50" : "border-dashed border-border")}>
                      {s.logo ? (
                        <img src={s.logo} alt="" className="h-10 w-14 shrink-0 object-contain" />
                      ) : (
                        <span className={cn("grid size-10 shrink-0 place-items-center rounded-full", s.ok ? "bg-primary/15 text-primary" : "bg-secondary text-muted-foreground")}>{s.icon}</span>
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                          {s.title} {s.ok && <CheckCircle2 className="size-3 text-primary" />}
                        </div>
                        <div className="truncate text-sm font-semibold">{s.main}</div>
                        <div className="truncate text-xs text-muted-foreground">{s.sub}</div>
                      </div>
                    </div>
                    {i < 2 && <div className="hidden shrink-0 items-center self-center text-primary md:flex" aria-hidden>➜</div>}
                  </Fragment>
                ))}
              </div>
            </section>
          );
        })()}

        <SectionCard icon={<Printer className="size-4" />} title="Perfis de máquina" subtitle="Reutilizáveis em qualquer projeto" action={<Link to="/maquinas" className="shrink-0 text-xs text-primary underline">Cadastrar marcas e perfis</Link>}>
          <ul className="space-y-2">
              {profiles.map((p) => {
                const isActive = p.id === activeProfileId;
                const logo = profileLogo(p, brands);
                const isEmpty = !!p.empty;
                return (
                <li key={p.id} className={cn(
                  "flex min-w-0 flex-col gap-2 rounded border p-3 text-sm transition-colors",
                   isActive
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
                  </span>
                  {isEmpty ? (
                    <span className="text-xs leading-relaxed text-muted-foreground">
                       Sem configuração salva — selecione este perfil e ajuste as configurações para preenchê-lo.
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
                        <button
                          type="button"
                          onClick={() => applyProfileById(p.id)}
                           title="Selecionar este perfil para editar e salvar automaticamente"
                          className="rounded border border-border px-2 py-0.5 text-xs hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
                        >
                           {isActive ? "Selecionado" : "Selecionar"}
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
                          onClick={() => duplicateProfile(p.id)}
                          disabled={isEmpty}
                          title={isEmpty ? "Perfil sem configuração salva" : "Duplicar este perfil com a mesma configuração"}
                          aria-label={`Duplicar perfil ${p.name}`}
                          className="rounded p-1 hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Copy className="size-3.5" />
                        </button>
                    <button
                      type="button"
                      aria-label={p.brandId ? `Limpar configuração do perfil ${p.name}` : `Excluir perfil ${p.name}`}
                      title={p.brandId ? "Limpar configuração (o perfil da marca permanece — exclua na tela Máquinas)" : "Excluir perfil definitivamente"}
                       disabled={!!p.brandId && isEmpty}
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
        </SectionCard>

        <SectionCard icon={<Wrench className="size-4" />} title="Ferramentas">
           <ToolPresetsPanel tools={cnc.tools} onApply={(tools) => { save({ tools, hole35Tool: null }); setToolsVersion((v) => v + 1); }} />
          {!cnc.activePostId && pieces.some((piece) => piece.operations.some(isRhexVBitBevel)) && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button type="button" className="rounded border border-border px-2 py-1 hover:bg-secondary"
                disabled={cnc.tools.filter((tool) => tool.number === RAIZEN_VBIT.number).length === 1 && cnc.tools.some(isRaizenVBit)}
                onClick={() => {
                  const existing = cnc.tools.filter((tool) => tool.number === RAIZEN_VBIT.number);
                  if (existing.length > 1 || existing.some((tool) =>
                    tool.diameter !== RAIZEN_VBIT.diameter || tool.passDepth !== RAIZEN_VBIT.passDepth ||
                    tool.feed !== RAIZEN_VBIT.feed || tool.plungeFeed !== RAIZEN_VBIT.plungeFeed ||
                    tool.spindle !== RAIZEN_VBIT.spindle || (tool.vBitAngle !== undefined && tool.vBitAngle !== 90))) {
                    toast.error("A T9 está cadastrada com outros parâmetros. Confira o cadastro da ferramenta antes de confirmar a V-bit.");
                    return;
                  }
                  save({ tools: [...cnc.tools.filter((tool) => tool.number !== RAIZEN_VBIT.number), { ...RAIZEN_VBIT }] });
                  setToolsVersion((version) => version + 1);
                }}>
                Confirmar T9 V-bit 90° · Ø32 mm
              </button>
              <span className="text-muted-foreground">20.000 rpm · 4.000 mm/min · mergulho 2.000 mm/min · 8 mm por passada</span>
            </div>
          )}
          <ul key={`${activeProfileId ?? "project"}-${toolsVersion}`} className="grid gap-2">
            {cnc.tools.map((t, i) => (
              <li key={i} className="flex flex-wrap items-end gap-2 rounded border border-border bg-secondary/40 p-2">
                <Field label="T#" className="w-14 shrink-0">
                  <input className="w-full rounded border border-input bg-card px-1 py-1 text-center text-xs" value={t.number} onChange={(e) => updateTool(i, { number: num(e.target.value) })} />
                </Field>
                <Field label="Descrição" className="min-w-40 flex-[2_1_0%]">
                  <input className="w-full rounded border border-input bg-card px-2 py-1 text-sm" value={t.description} onChange={(e) => updateTool(i, { description: e.target.value })} />
                </Field>
                <Field label="Ø (mm)" className="w-20 shrink-0">
                  <input type="number" step="0.01" className="w-full rounded border border-input bg-card px-1 py-1 text-xs" defaultValue={t.diameter} onBlur={(e) => { const v = num(e.target.value); if (Number.isFinite(v)) updateTool(i, { diameter: v }); }} />
                </Field>
                <Field label="Spindle (rpm)" className="w-24 shrink-0">
                  <input type="number" className="w-full rounded border border-input bg-card px-1 py-1 text-xs" defaultValue={t.spindle} onBlur={(e) => { const v = num(e.target.value); if (Number.isFinite(v)) updateTool(i, { spindle: v }); }} />
                </Field>
                <Field label="Corte (mm/min)" className="w-28 shrink-0">
                  <input type="number" className="w-full rounded border border-input bg-card px-1 py-1 text-xs" defaultValue={t.feed} onBlur={(e) => { const v = num(e.target.value); if (Number.isFinite(v)) updateTool(i, { feed: v }); }} />
                </Field>
                <Field label="Mergulho (mm/min)" className="w-28 shrink-0">
                  <input type="number" className="w-full rounded border border-input bg-card px-1 py-1 text-xs" defaultValue={t.plungeFeed} onBlur={(e) => { const v = num(e.target.value); if (Number.isFinite(v)) updateTool(i, { plungeFeed: v }); }} />
                </Field>
                <Field label="Prof./passada (0 = única)" className="w-28 shrink-0">
                  <input type="number" className="w-full rounded border border-input bg-card px-1 py-1 text-xs" defaultValue={t.passDepth} onBlur={(e) => { const v = num(e.target.value); if (Number.isFinite(v)) updateTool(i, { passDepth: v }); }} />
                </Field>
                <button type="button" aria-label="Remover ferramenta" onClick={() => save({ tools: cnc.tools.filter((_, k) => k !== i) })} className="rounded p-1.5 hover:bg-secondary"><Trash2 className="size-3.5" /></button>
              </li>
            ))}
          </ul>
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
        </SectionCard>

        <SectionCard icon={<Settings2 className="size-4" />} title="Parâmetros gerais">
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
                {BUILTIN_POSTS.map((p) => (
                  <option key={p.id} value={p.id}>{p.label} (embutido)</option>
                ))}
                {(cnc.customPosts ?? []).map((p) => (
                  <option key={p.id} value={p.id}>{p.name} (.{p.extension})</option>
                ))}
              </select>
              <button type="button" disabled={loadingPp} onClick={() => ppInputRef.current?.click()} className="flex shrink-0 items-center gap-1 rounded border border-border px-2 py-1 text-xs hover:bg-secondary disabled:opacity-40">
                <Upload className="size-3.5" /> {loadingPp ? "Lendo…" : "Importar .pp"}
              </button>
              {cnc.activePostId && !builtinPost(cnc.activePostId) && (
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
          {cnc.activePostId===TURBO_DUO_POST_ID && (
            <details className="rounded border border-border bg-card px-3 py-2 text-sm">
              <summary className="cursor-pointer font-semibold">
                Furação sequencial por proximidade — Weihong NK280B
              </summary>
              <p className="mt-2 text-xs text-muted-foreground">
                Somente para a Turbo Duo DNA Aspire: furos de brocas diferentes na mesma
                região podem ser executados em sequência, com troca convencional M6.
                A função não aciona brocas simultaneamente e não usa deslocamentos físicos
                do pente. Revise a simulação, a retração e as trocas de ferramenta na NK280B.
              </p>
              <label className="mt-3 flex items-center gap-2 text-xs font-semibold text-foreground">
                <input type="checkbox"
                  aria-label="Ativar furação sequencial por proximidade na Turbo Duo DNA"
                  checked={cnc.turboDuoSequentialDrilling?.enabled===true}
                  onChange={e=>save({turboDuoSequentialDrilling:{
                    enabled:e.target.checked,radiusMm:nk280bProximityRadiusMm,
                  }})}/>
                Ativar a reordenação SEQUENCIAL dos furos na exportação TAP
              </label>
              <p className="mt-1 text-xs text-muted-foreground">
                Desligado por padrão. Ativar altera apenas a ordem dos furos elegíveis
                neste pós; não altera diâmetros, profundidades ou cortes das peças.
              </p>
              <label className="mt-2 block text-xs text-foreground">
                Distância máxima entre centros (mm) — limite para agrupar furos
                <input type="number" min={1} max={500} step={1}
                  aria-label="Distância para furação sequencial por proximidade na NK280B"
                  className="mt-1 w-full rounded border border-input bg-card px-2 py-1.5"
                  value={nk280bProximityRadiusMm}
                  onChange={e=>{
                    const value=Number(e.target.value);
                    if(Number.isFinite(value)&&value>=1&&value<=500)
                      save({turboDuoSequentialDrilling:{
                        enabled:cnc.turboDuoSequentialDrilling?.enabled===true,radiusMm:value,
                      }});
                  }}/>
              </label>
              <p role="status" className="mt-2 text-xs font-medium">
                {nk280bProximityReview
                  ? `${nk280bProximityReview.groups.length} agrupamento(s) candidato(s) em ${r?.filename??"chapa"}; ${nk280bProximityReview.candidateHoles} furo(s) em grupos entre ${nk280bProximityReview.totalDrillHoles} operações DRILL.`
                  : "Execute o Nesting para analisar os furos da chapa."}
              </p>
              {r?.nk280bSequential&&(
                <div className="mt-2 space-y-1 rounded border border-border/60 p-2 text-xs">
                  <p className="font-semibold">
                    {r.nk280bSequential.enabled
                      ? r.nk280bSequential.applied
                        ? "Sequência por proximidade aplicada no TAP desta chapa."
                        : "Modo ligado; não houve reordenação elegível nesta chapa."
                      : "Prévia comparativa — ordem original preservada."}
                  </p>
                  <p>Trocas de ferramenta (sequência inteira): {r.nk280bSequential.metrics.toolChangesBefore} → {r.nk280bSequential.metrics.toolChangesAfter}.</p>
                  <p>Percurso XY estimado entre operações: {r.nk280bSequential.metrics.travelXYBeforeMm.toFixed(0)} → {r.nk280bSequential.metrics.travelXYAfterMm.toFixed(0)} mm.</p>
                  <p className="text-muted-foreground">
                    Agrupamentos: {r.nk280bSequential.metrics.groups};
                    furos envolvidos: {r.nk280bSequential.metrics.groupedDrills}.
                    Percurso estimado não inclui a duração das trocas M6.
                    Proximidade não garante redução do tempo total.
                  </p>
                </div>
              )}
              {nk280bProximityReview?.groups.slice(0,6).map(group=>(
                <div key={group.id} className="mt-2 rounded border border-border/60 p-2 text-xs">
                  <strong>Grupo {group.id} — {group.holes.length} brocas candidatas</strong>
                  <p className="text-muted-foreground">
                    Maior distância entre centros: {group.maxCenterDistanceMm.toFixed(1)} mm.
                  </p>
                  <p className="mt-1 break-words text-muted-foreground">
                    {group.holes.map(h=>`T${h.tool} Ø${h.diameterMm} (${Math.round(h.xMm)}, ${Math.round(h.yMm)})`).join(" · ")}
                  </p>
                </div>
              ))}
              {(nk280bProximityReview?.groups.length??0)>6&&
                <p className="mt-2 text-xs text-muted-foreground">Exibindo os seis primeiros grupos desta chapa.</p>}
              <p className="mt-2 text-xs font-semibold text-amber-600 dark:text-amber-400">
                {cnc.turboDuoSequentialDrilling?.enabled
                  ? "MODO EXPERIMENTAL — o TAP mantém M6 e G0/G1 convencionais, mas a ordem dos furos pode mudar. Simule e homologue na máquina."
                  : "DESLIGADO — esta prévia não altera o TAP. Nenhuma furação simultânea será emitida."}
              </p>
            </details>
          )}
          {(() => {
            const ap = cnc.customPosts?.find((x) => x.id === cnc.activePostId);  // embutidos têm sinal fixo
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
        </SectionCard>

        <SectionCard icon={<TrendingUp className="size-4" />} title="Rampa suave e peças pequenas">
          <Field label="Rampa suave na entrada">
            {(() => {
              const selected = cnc.rampTools ?? [cnc.rampTool ?? 3];
              const isDrill = (d: string) => /broca/i.test(d);
              const rampable = cnc.tools.filter((t) => !isDrill(t.description));
              const label = selected.length ? selected.map((n) => `T${n}`).join(", ") : "nenhuma";
              return (
                <>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={cnc.rampEnabled ?? true} onChange={(e) => save({ rampEnabled: e.target.checked })} /> Adicionar rampas ({label})</label>
                  {cnc.tools.length === 0 ? (
                    <p className="mt-1 text-xs text-muted-foreground">Importe um .vtdb ou cadastre ferramentas para escolher quais usam rampa.</p>
                  ) : rampable.length === 0 ? (
                    <p className="mt-1 text-xs text-muted-foreground">Só há brocas cadastradas — brocas não usam rampa.</p>
                  ) : (
                    <div className="mt-1 grid gap-1">
                      {rampable.map((t) => (
                        <label key={t.number} className="flex items-center gap-2 text-xs">
                          <input
                            type="checkbox"
                            checked={selected.includes(t.number)}
                            onChange={(e) => {
                              const next = e.target.checked ? [...selected, t.number] : selected.filter((n) => n !== t.number);
                              save({ rampTools: next.sort((a, b) => a - b) });
                            }}
                          />
                          T{t.number} · {t.description} Ø{t.diameter}
                        </label>
                      ))}
                    </div>
                  )}
                </>
              );
            })()}
          </Field>
           <NumField label="Distância da rampa (mm)" value={cnc.rampDistance ?? 40} onChange={(v) => save({ rampDistance: v })} />
           <NumField label="Peça pequena: área abaixo de (m²)" value={cnc.smallPieceArea ?? 0.1} onChange={(v) => save({ smallPieceArea: v })} />
            <NumField label="Película na 1ª passagem (mm)" value={cnc.onionSkin ?? 1} onChange={(v) => save({ onionSkin: v })} />
        </SectionCard>

        <SectionCard icon={<Crosshair className="size-4" />} title="Ferramenta por camada da chapa">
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
                <Field label="Percurso do pocket">
                  <select
                    className="w-full rounded border border-input bg-card px-2 py-1 text-sm"
                    value={cnc.pocketStrategy ?? "OFFSET"}
                    onChange={(e) => save({ pocketStrategy: e.target.value as "OFFSET" | "RASTER" })}
                  >
                    <option value="OFFSET">Offset (anéis concêntricos)</option>
                    <option value="RASTER">Raster (zigue-zague)</option>
                  </select>
                </Field>
                <Field label="Direção do corte (pocket)">
                  <select
                    className="w-full rounded border border-input bg-card px-2 py-1 text-sm"
                    value={(cnc.pocketClimb ?? true) ? "climb" : "conv"}
                    onChange={(e) => save({ pocketClimb: e.target.value === "climb" })}
                  >
                    <option value="climb">Subir (climb)</option>
                    <option value="conv">Convencional</option>
                  </select>
                </Field>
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
        </SectionCard>

        {(() => {
          const mills = cnc.tools.filter((t) => !/BROCA/i.test(t.description));
          const missing = cnc.thickCutTool != null && !cnc.tools.some((t) => t.number === cnc.thickCutTool);
          return (
            <SectionCard icon={<Ruler className="size-4" />} title={`Chapas grossas (≥ ${cnc.thickCutMinThickness ?? 25} mm) — fresa de corte`}>
              <div className="grid gap-2 sm:grid-cols-2">
                <Field label="Espessura mínima (mm)">
                  <input type="number" min={1} step={0.5} className="w-full rounded border border-input bg-card px-2 py-1 text-sm"
                    value={cnc.thickCutMinThickness ?? 25}
                    onChange={(e) => { const v = Number(e.target.value); if (v > 0) save({ thickCutMinThickness: v }); }} />
                </Field>
                <Field label="Fresa de corte">
                  <select className="w-full rounded border border-input bg-card px-2 py-1 text-sm"
                    value={cnc.thickCutTool ?? ""}
                    onChange={(e) => save({ thickCutTool: e.target.value ? Number(e.target.value) : null })}>
                    <option value="">Usar padrão normal</option>
                    {mills.map((t) => <option key={t.number} value={t.number}>T{t.number} · {t.description} Ø{t.diameter}</option>)}
                  </select>
                  {missing && <span className="mt-1 block text-xs text-destructive">T{cnc.thickCutTool} não existe no banco de ferramentas.</span>}
                </Field>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">Vale para corte externo e recorte interno. Ferramenta definida por camada tem prioridade.</p>
            </SectionCard>
          );
        })()}

        <SectionCard icon={<Ruler className="size-4" />} title="Corte por linha única">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={!!cnc.commonLineEnabled} onChange={(e) => save({ commonLineEnabled: e.target.checked })} />
            Ativar corte por linha única entre peças grandes
          </label>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <Field label="Área mínima de cada peça (mm²)">
              <input type="number" min={1} step={10000} className="w-full rounded border border-input bg-card px-2 py-1 text-sm"
                value={cnc.commonLineMinArea ?? 350000}
                onChange={(e) => { const v = Number(e.target.value); if (v > 0) save({ commonLineMinArea: v }); }} />
            </Field>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Peças retangulares com aresta igual ficam afastadas só pelo diâmetro da fresa de corte; a divisória é cortada uma vez, antes dos contornos. Reprocesse o nesting após alterar. Recomendado com fresa de compressão.</p>
        </SectionCard>



        <SectionCard icon={<Layers className="size-4" />} title="Padrão por tipo de operação">
          <details className="rounded border border-border bg-secondary/40 p-3">
            <summary className="cursor-pointer text-xs font-medium">Mostrar padrões por operação (fallback)</summary>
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
        </SectionCard>
      </aside>
      )}

      {tab === "simulacao"&&f4gCustomPendings.length>0&&(
        <details open className="mx-3 my-2 shrink-0 rounded border border-critical/50 bg-critical/5 text-sm">
          <summary className="cursor-pointer px-3 py-2 font-semibold text-critical">
            Usinagens F4G não interpretadas — {f4gCustomPendings.length} pendência(s) bloqueantes
          </summary>
          <p className="px-3 pb-2 text-xs text-muted-foreground">
            Nenhuma operação é descartada automaticamente. Selecione a peça para
            descartar conscientemente a usinagem ou informar as coordenadas reais.
          </p>
          <div className="max-h-56 space-y-2 overflow-y-auto px-3 pb-3">
            {f4gCustomPendings.map(({issue,piece,operation})=>(
              <div key={issue.operationId} className="flex flex-wrap items-start justify-between gap-2 rounded border border-border bg-card p-2">
                <p className="min-w-0 flex-1 break-all text-xs">{issue.message}</p>
                <Link to="/pecas" search={{pieceId:piece.id,operationId:operation.id}}
                  onClick={()=>openPieceEditor(piece.id,operation.id)}
                  className="shrink-0 rounded border border-accent px-2 py-1 text-xs font-semibold text-accent hover:bg-accent/10">
                  Ir para a peça
                </Link>
              </div>
            ))}
          </div>
        </details>
      )}
      {tab === "simulacao" && (!nesting || !r ? (
        <div className="technical-viewer flex min-h-0 flex-1 flex-col">
          {pieces.length > 0 && <TapExportBlockers blockers={manufacturingGate.blockers} results={results} pieces={pieces} onSelectSheet={setIdx} onEditPiece={openPieceEditor} />}
          <div className="flex justify-end border-b border-border bg-card px-4 py-2">{f4gToolbarButton}</div>
          <p className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">Execute o nesting para gerar os arquivos .TAP.</p>
        </div>
      ) : (
        <section className="cnc-console flex min-h-0 min-w-0 flex-col overflow-hidden border border-border bg-card" aria-label="Visualização CNC">
          {nestingStale && (
            <p className="flex items-center gap-2 border-b border-warning/40 bg-warning/10 px-4 py-1 text-xs font-medium text-warning">
              <AlertTriangle className="size-4" /> NESTING DESATUALIZADO — reprocesse o nesting antes de exportar os arquivos .TAP.
            </p>
          )}
          <TapExportBlockers blockers={manufacturingGate.blockers} results={results} pieces={pieces} onSelectSheet={setIdx} onEditPiece={openPieceEditor} />
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-4 py-2 sm:px-5">
            <div className="flex min-w-0 items-center gap-3">
              <span className={cn("size-2.5 shrink-0 rounded-full",
                sheetExportStatus(r,manufacturingGate.canExport)==="released"
                  ? "bg-success" : "bg-critical")} />
              <div>
                <h2 className="font-display text-sm font-semibold">Console de simulação CNC</h2>
                <p className="num text-xs text-muted-foreground">{r.filename} · {r.sheet.width} × {r.sheet.height} mm · espessura {r.sheet.thickness ?? "NÃO INFORMADA"}</p>
              </div>
            </div>
            <div
              aria-label={`Máquina usada para exportar: ${exportMachine.name}`}
              className="mx-auto flex min-w-0 items-center gap-2.5 rounded border border-border bg-muted/40 px-3 py-1"
            >
              {exportMachine.logo && <img src={exportMachine.logo} alt="" className="max-h-6 w-auto max-w-24 shrink-0 object-contain" />}
              <div className="min-w-0 text-right">
                <p className="tech-label">Máquina da exportação</p>
                <p className="num truncate text-xs font-semibold">{exportMachine.name}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <SheetExportStatusSelect
                results={results}
                selectedIndex={idx}
                onSelectedIndexChange={setIdx}
                projectCanExport={manufacturingGate.canExport}
              />
              {f4gToolbarButton}
              <button type="button" disabled={!r.text || !manufacturingGate.canExport} onClick={() => { if (!r.text || !manufacturingGate.canExport) return; downloadBlob(r.text, r.filename); toast.success(`${r.filename} exportado`); }} className="flex h-8 items-center gap-1.5 rounded bg-primary px-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-40">
              <Download className="size-4" /> EXPORTAR TAP
              </button>
              {results.length > 1 && (
              <button type="button" disabled={!manufacturingGate.canExport || results.some((x) => !x.text)} onClick={async () => { if (!manufacturingGate.canExport) return; const z = await buildAllTapsZip(results); if (z) downloadBlob(z, "CHAPAS_TAP.zip"); }} className="flex h-8 items-center gap-1.5 rounded border border-border bg-card px-3 text-sm font-medium hover:bg-secondary disabled:opacity-40">
                <Download className="size-4" /> Exportar todas (ZIP)
              </button>)}
            </div>
          </div>

          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <ToolpathSimulation result={r} pieces={pieces} tools={cnc.tools} summary={
              <div className="divide-y divide-border">
                <div className="p-3">
                  <p className="tech-label mb-2">Operações programadas</p>
                  {nk280bProximityReview&&(
                    <p className="mb-2 text-xs text-muted-foreground">
                      NK280B: {r.nk280bSequential?.enabled
                        ? r.nk280bSequential.applied
                          ? "furação sequencial por proximidade ativa"
                          : "sequencial ativada, sem grupo aplicável"
                        : "prévia de furação sequencial desligada"} ·
                      {nk280bProximityReview.groups.length} grupo(s) próximo(s).
                      Revise a configuração e as trocas M6.
                    </p>
                  )}
                  <p className="mb-2 text-xs text-muted-foreground">
                    Sobras CNC: {project.settings.offcutGeneration?.mode==="none"
                      ? "recorte desativado"
                      : project.settings.offcutGeneration?.mode==="material"
                        ? `somente ${project.settings.offcutGeneration.material||"material não selecionado"}`
                        : project.settings.offcutGeneration?.mode==="sheets"
                          ? "seleção individual por chapa"
                          : "todos os materiais"} · configurável em Nesting.
                  </p>
                  <dl className="num space-y-1.5 text-xs">
                    {([
                      ["Furos", r.counts.DRILL + r.counts.BORE],
                      ["Rasgos", r.counts.SLOT],
                      ["Canais", r.counts.CHANNEL],
                      ["Recortes", r.counts.INNER_CUT],
                      ["Pockets", r.counts.POCKET],
                      ...(r.counts.BEVEL ? [["Chanfros 45°", r.counts.BEVEL] as const] : []),
                      ["Externos", r.counts.OUTER_CUT],
                      ["Recortes de sobras CNC", r.ops.filter(o=>o.layer===OFFCUT_LAYER).length],
                      ["Peças pequenas (2 passagens)", r.smallPieces],
                    ] as const).map(([label, count]) => <div key={label} className="flex items-baseline justify-between gap-2"><dt>{label}</dt><dd className="shrink-0 font-semibold">{count}</dd></div>)}
                  </dl>
                </div>
                <div className="p-3">
                  <p className="tech-label mb-1">Ferramentas</p>
                  <p className="num break-words text-sm font-semibold">{r.toolsUsed.map((t) => `T${t}`).join(" · ") || "—"}</p>
                </div>
                <div className="p-3">
                  <p className="tech-label mb-2">Tempo estimado</p>
                  <dl className="num space-y-1.5 text-xs">
                    <div className="flex justify-between gap-2"><dt>Esta chapa</dt><dd className="shrink-0 font-semibold">{formatDuration(estimates[results.indexOf(r)]?.seconds ?? 0)}</dd></div>
                    {results.length > 1 && <div className="flex justify-between gap-2"><dt>Lote ({results.length} chapas)</dt><dd className="shrink-0 font-semibold">{formatDuration(lotSeconds)}</dd></div>}
                    <div className="flex justify-between gap-2"><dt>Trocas de ferramenta</dt><dd className="shrink-0 font-semibold">{estimates[results.indexOf(r)]?.toolChanges ?? 0}</dd></div>
                  </dl>
                </div>
                {(() => {
                  const checks = preflightChecks(r, { tools: cnc.tools, nestingStale, hasProfile: !!activeProfile, conflicts: r.sheet.items.filter((pl) => conflictIds.has(pl.instanceId)).length });
                  const st = preflightStatus(checks);
                  return (
                    <div className="p-3">
                      <p className="tech-label mb-2">Checklist pré-voo</p>
                      <p className={cn("mb-2 text-sm font-semibold", st === "ok" ? "text-success" : st === "warn" ? "text-warning" : "text-critical")}>
                        {st === "ok" ? "Pronto para usinagem" : st === "warn" ? "Liberado com avisos" : "Corrija antes de usinar"}
                      </p>
                      <ul className="space-y-1.5 text-xs">
                        {checks.map((c) => (
                          <li key={c.id} className="flex items-start gap-1.5">
                            {c.status === "ok" ? <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" /> : <AlertTriangle className={cn("mt-0.5 size-3.5 shrink-0", c.status === "warn" ? "text-warning" : "text-critical")} />}
                            <span><span className="font-semibold">{c.label}</span><span className="block text-muted-foreground">{c.detail}</span></span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })()}
                <div className={cn("p-3",
                  sheetExportStatus(r,manufacturingGate.canExport)==="released"
                    ? "text-success" : "text-critical")}>
                  <p className="tech-label mb-2">Validação do arquivo</p>
                  <p className="flex items-start gap-1.5 text-sm font-semibold">
                    {sheetExportStatus(r,manufacturingGate.canExport)==="released"
                      ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
                      : <AlertTriangle className="mt-0.5 size-4 shrink-0" />}
                    {sheetExportStatus(r,manufacturingGate.canExport)==="released"
                      ? "Aprovado para exportação" : "Exportação bloqueada"}
                  </p>
                  {r.issues.length > 0 && <ul className="mt-2 space-y-1 break-words text-xs">{r.issues.map((i, k) => <li key={k}>{i.level === "ERROR" ? "ERRO" : "AVISO"}: {i.message}</li>)}</ul>}
                </div>
              </div>
            } />
          </div>
        </section>
      ))}
      </div>
    </div>
  );
}

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn("block space-y-1", className)}>
      <span className="tech-label">{label}</span>
      {children}
    </label>
  );
}

function SectionCard({ icon, title, subtitle, action, children }: { icon: React.ReactNode; title: string; subtitle?: string | undefined; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="min-w-0 overflow-hidden rounded border border-border bg-card">
      <div className="flex min-w-0 items-center gap-2 border-b border-border bg-secondary/40 px-3 py-2">
        <span className="grid size-7 shrink-0 place-items-center rounded bg-primary/10 text-primary">{icon}</span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold">{title}</h3>
          {subtitle && <p className="truncate text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        {action}
      </div>
      <div className="space-y-2 p-3">{children}</div>
    </section>
  );
}

function NumField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  return (
    <Field label={label}>
      <input className="w-full rounded border border-input bg-card px-2 py-1 text-sm" type="number" step="0.001" value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => { const v = num(draft); if (Number.isFinite(v)) onChange(v); else setDraft(String(value)); }} />
    </Field>
  );
}
