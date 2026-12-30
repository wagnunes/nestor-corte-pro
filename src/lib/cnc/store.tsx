/**
 * Estado da aplicação (camada de persistência local com API estável, pronta para
 * ser substituída por backend/Supabase sem alterar os componentes).
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type Context, type ReactNode } from "react";
import { runAudit } from "./audit";
import { assignSheetMaterialIndexes } from "./sheet-naming";
import { DEFAULT_TOOLS, defaultProject } from "./demo";
import type { Offcut } from "./offcuts";
import { areaWeightedUtilization, canPlaceAt, compareNestingPlans, nextAllowedRotation, runNesting } from "./nesting";
import { nestInBackground } from "./nesting-background";
import { orientPieceToGrainY } from "./parser";
import { withGrainGroup } from "./grain-groups";
import { actualArea } from "./nesting-shapes";
import { applyOperationToPieces, applyOperationsToPieces, type OperationApplyScope } from "./apply-operation-equal-pieces";
import { specForThickness } from "./import-sheet";
import { buildReplacementCut, type ReplacementSelection } from "./replacement-cut";
import type { EnvironmentConstruction } from "./parametric-walls";

import type { OcrValidationReport } from "./ocr-validation";
import type {
  AuditReport,
  CNCOperation,
  Issue,
  NestedSheet,
  NestingResult,
  Piece,
  PlacedPiece,
  Project,
  ProjectVersion,
  Rotation,
  Tool,
} from "./types";
import type { ProjectSettings as NestSettings } from "./types";
import { validateProject, type ValidationResult } from "./validation";
import { PRINT_TECHNICAL_PALETTE as PALETTE } from "./visual-palette";

const STORAGE_KEY = "cnc-nest-pro:v1";
const SYNC_APP = "cnc-nest-pro-sync";
/** Janelas do editor abertas por esta janela (sincronização direta via postMessage). */
const childWindows = new Set<Window>();

/** Abre (ou reaproveita) a janela do editor de peça e a registra para sincronização. */
export function openPieceEditor(pieceId: string, operationId?: string) {
  const focus=operationId?`?operationId=${encodeURIComponent(operationId)}`:"";
  const w=window.open(`/pecas/editar/${encodeURIComponent(pieceId)}${focus}`,
    "nestor-editor-peca","width=1100,height=900");
  if(w){
    childWindows.add(w);
    w.focus();
  }
}

export interface OperationColors {
  CORTE: string;
  FURO: string;
  RASGO: string;
  POCKET: string;
  MARCACAO: string;
  VEIO: string;
}

export const DEFAULT_COLORS: OperationColors = {
  CORTE: PALETTE.cut,
  FURO: PALETTE.hole,
  RASGO: PALETTE.slot,
  POCKET: PALETTE.pocket,
  MARCACAO: PALETTE.mark,
  VEIO: PALETTE.grain,
};

interface Snapshot {
  pieces: Piece[];
  nesting: NestingResult | null;
}

interface State {
  project: Project;
  pieces: Piece[];
  csvPieces: Piece[];
  jsonPieces: Piece[];
  
  tools: Tool[];
  nesting: NestingResult | null;
  nestingStale: boolean;
  colors: OperationColors;
  versions: ProjectVersion[];
  exportUnlocked: boolean;
  exportUnlockReason: string;
  files: { name: string; kind: "CSV" | "JSON"; size: number; at: string }[];
  /** Relatório da validação automática pós-OCR (importação de PDF) */
  ocrReport: OcrValidationReport | null;
  /** Versão da normalização que mantém o veio e a geometria da peça no eixo Y. */
  grainYAxisVersion: number;
}

export type ProjectFileData = Omit<State, "exportUnlocked" | "exportUnlockReason">;

interface Ctx extends State {
  openLocal: (data: ProjectFileData) => void;
  validation: ValidationResult;
  audit: AuditReport;
  setProject: (p: Project) => void;
  setEnvironmentConstruction: (drawing: EnvironmentConstruction) => void;
  setPieces: (p: Piece[], source: "csv" | "json" | "merge") => void;
  updatePiece: (id: string, patch: Partial<Piece>) => void;
  /** Cria/reordena/remove um grupo de continuidade de veio em um único passo do histórico. */
  setGrainGroup: (orderedIds: string[], groupId: string | null) => string | null;
  updateOperation: (pieceId: string, opId: string, patch: Partial<CNCOperation>) => void;
  addOperation: (pieceId: string, op: CNCOperation) => void;
  addOperationToMatchingPieces: (pieceId: string, op: CNCOperation, scope: OperationApplyScope) => void;
  addOperationsToMatchingPieces: (pieceId: string, ops: CNCOperation[], scope: OperationApplyScope) => void;
  removeOperation: (pieceId: string, opId: string) => void;
  addPiece: (piece: Piece | Piece[]) => void;
  removePiece: (id: string) => void;
  
  setTools: (t: Tool[]) => void;
  setColors: (c: OperationColors) => void;
  registerFile: (f: { name: string; kind: "CSV" | "JSON"; size: number }) => void;
  reprocess: (onProgress?: (stage: string, pct: number) => void, offcuts?: Offcut[], signal?: AbortSignal) => Promise<void>;
  movePlaced: (instanceId: string, x: number, y: number, ignoreCollision?: boolean, recordUndo?: boolean) => boolean;
  /** Grava um único passo de desfazer no início de um arraste. */
  beginDrag: () => void;
  /** Move uma peça já posicionada para outra chapa. Retorna null em sucesso ou o motivo da recusa. */
  movePlacedToSheet: (instanceId: string, targetSheetIndex: number, ignoreCollision?: boolean) => string | null;
  /** Gira a peça; retorna null em sucesso ou o motivo da recusa. */
  rotatePlaced: (instanceId: string, ignoreCollision?: boolean) => string | null;
  deletePlaced: (instanceId: string) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  unlockExport: (reason: string) => void;
  setOcrReport: (r: OcrValidationReport | null) => void;
  loadDemo: () => void;
  reset: () => void;
  /** Projeto salvo na nuvem atualmente aberto (null = ainda não salvo). */
  currentProjectId: string | null;
  /** Há alterações não salvas na nuvem. */
  dirty: boolean;
  saveToCloud: () => Promise<void>;
  loadFromCloud: (id: string, options?: { generateReplacement?: boolean }) => Promise<void>;
  createReplacement: (selection: ReplacementSelection) => Promise<{ id: string; name: string }>;
  newProject: () => void;
}

/**
 * Contexto guardado em globalThis: durante HMR o módulo pode ser reavaliado e
 * gerar duas instâncias de contexto (Provider de uma, consumidor de outra),
 * causando "useCnc deve ser usado dentro de CncProvider" e tela branca.
 */
const CTX_KEY = "__cncNestProContext__";
const globalScope = globalThis as unknown as Record<string, Context<Ctx | null> | undefined>;
const CncContext: Context<Ctx | null> =
  globalScope[CTX_KEY] ?? (globalScope[CTX_KEY] = createContext<Ctx | null>(null));

function initialState(): State {
  return {
    project: defaultProject(),
    pieces: [],
    csvPieces: [],
    jsonPieces: [],
    
    tools: DEFAULT_TOOLS,
    nesting: null,
    nestingStale: false,
    colors: DEFAULT_COLORS,
    versions: [],
    exportUnlocked: false,
    exportUnlockReason: "",
    files: [],
    ocrReport: null,
    grainYAxisVersion: 2,
  };
}

export function CncProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>(initialState);
  const stateRef = useRef(state);
  stateRef.current = state;
  const [hydrated, setHydrated] = useState(false);
  const undoStack = useRef<Snapshot[]>([]);
  const redoStack = useRef<Snapshot[]>([]);
  const [stackVersion, setStackVersion] = useState(0);
  const [currentProjectId, setCurrentProjectId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const skipDirty = useRef(true);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as State;
        let mustRecalculate = false;
        // Só migra a chapa padrão antiga; dimensões personalizadas continuam intactas.
        // Posições anteriores não podem ser rotacionadas sem reprocessamento.
        if (saved.project?.settings?.sheet?.width === 2740 && saved.project.settings.sheet.height === 1840) {
          saved.project = {
            ...saved.project,
            settings: {
              ...saved.project.settings,
              sheet: { ...saved.project.settings.sheet, width: 1840, height: 2740 },
            },
          };
          saved.nesting = null;
          saved.nestingStale = false;
          saved.exportUnlocked = false;
          saved.exportUnlockReason = "";
          mustRecalculate = true;
        }
        // Migra peças importadas antes da regra de veio no eixo Y. A geometria,
        // operações, contorno e fitas são girados juntos pelo normalizador.
        if (saved.grainYAxisVersion !== 2) {
          saved.csvPieces = (saved.csvPieces ?? []).map(orientPieceToGrainY);
          saved.jsonPieces = (saved.jsonPieces ?? []).map(orientPieceToGrainY);
          saved.pieces = (saved.pieces ?? []).map(orientPieceToGrainY);
          saved.grainYAxisVersion = 2;
          mustRecalculate = true;
        }
        // Planos antigos podiam conter peça com veio rotacionada em 90°/270°.
        const byId = new Map((saved.pieces ?? []).map((piece) => [piece.id, piece]));
        const hasInvalidGrainRotation = saved.nesting?.sheets.some((sheet) =>
          sheet.items.some((item) => {
            const piece = byId.get(item.pieceId);
            const hasGrain = piece?.grainDirection === "horizontal" || piece?.grainDirection === "vertical";
            return hasGrain && (item.rotation === 90 || item.rotation === 270);
          }),
        );
        if (hasInvalidGrainRotation) mustRecalculate = true;
        if (saved.nesting && !saved.nesting.sheets.every((sheet) => typeof sheet.materialIndex === "number")) {
          saved.nesting = { ...saved.nesting, sheets: assignSheetMaterialIndexes(saved.nesting.sheets) };
        }
        if (mustRecalculate && saved.nesting && saved.pieces?.length) {
          saved.nesting = runNesting(saved.pieces, saved.project.settings);
          saved.nestingStale = false;
          saved.exportUnlocked = false;
          saved.exportUnlockReason = "";
        }
        if (saved.nesting) saved.nesting = { ...saved.nesting, averageUtilization: areaWeightedUtilization(saved.nesting.sheets) };
        setState({ ...initialState(), ...saved });
      }
    } catch {
      /* estado corrompido: mantém padrão */
    }
    try {
      setCurrentProjectId(localStorage.getItem(STORAGE_KEY + ":cloudId"));
      setDirty(localStorage.getItem(STORAGE_KEY + ":dirty") === "1");
    } catch {
      /* ignora */
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    if (skipDirty.current) {
      skipDirty.current = false;
      return;
    }
    setDirty(true);
  }, [state.project, state.pieces, state.csvPieces, state.jsonPieces, state.nesting, state.tools, state.colors, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      if (currentProjectId) localStorage.setItem(STORAGE_KEY + ":cloudId", currentProjectId);
      else localStorage.removeItem(STORAGE_KEY + ":cloudId");
      localStorage.setItem(STORAGE_KEY + ":dirty", dirty ? "1" : "0");
    } catch {
      /* ignora */
    }
  }, [currentProjectId, dirty, hydrated]);

  // Projetos grandes não devem serializar centenas de peças a cada movimento
  // do mouse. Agrupa atualizações rápidas e grava a última versão ao sair.
  const persistenceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushPersistence = useCallback(() => {
    if (!hydrated) return;
    if (persistenceTimer.current !== null) {
      clearTimeout(persistenceTimer.current);
      persistenceTimer.current = null;
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stateRef.current));
    } catch {
      /* quota excedida: mantém em memória */
    }
  }, [hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    if (persistenceTimer.current !== null) clearTimeout(persistenceTimer.current);
    persistenceTimer.current = setTimeout(flushPersistence, 350);
  }, [state, hydrated, flushPersistence]);

  useEffect(() => {
    if (!hydrated) return;
    const onHidden = () => { if (document.visibilityState === "hidden") flushPersistence(); };
    window.addEventListener("pagehide", flushPersistence);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.removeEventListener("pagehide", flushPersistence);
      document.removeEventListener("visibilitychange", onHidden);
      flushPersistence();
    };
  }, [hydrated, flushPersistence]);

  // Sincronização entre janelas (ex.: editor de peças em janela separada).
  // A janela nova pede o estado ("hello"); as abertas respondem. O estado
  // carregado na abertura nunca é transmitido, para não sobrescrever as outras
  // janelas (ex.: quando o rascunho local excedeu a cota e está vazio).
  const channelRef = useRef<BroadcastChannel | null>(null);
  const fromRemote = useRef(false);
  const broadcastReady = useRef(false);
  const hydratedRef = useRef(false);
  hydratedRef.current = hydrated;
  const tabId = useRef(Math.random().toString(36).slice(2));
  const gotRemoteState = useRef(false);
  useEffect(() => {
    type Msg = { type: "hello" | "state"; from: string; state?: State; app?: string } | null;
    const handle = (msg: Msg, reply: (m: unknown) => void) => {
      if (!msg || msg.from === tabId.current) return;
      if (msg.type === "hello") {
        if (hydratedRef.current && broadcastReady.current) {
          reply({ type: "state", from: tabId.current, state: stateRef.current, app: SYNC_APP });
        }
        return;
      }
      if (msg.type === "state" && msg.state) {
        const openProject = stateRef.current.project;
        const incomingProject = msg.state.project;
        // A reposição mantém os IDs das peças, mas pertence a outro projeto.
        if (openProject.id !== incomingProject.id && (openProject.replacementOf || incomingProject.replacementOf)) return;
        if (incomingProject.id !== openProject.id && incomingProject.id.startsWith("local_")) setCurrentProjectId(null);
        gotRemoteState.current = true;
        fromRemote.current = true;
        setState(msg.state);
      }
    };
    let ch: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      ch = new BroadcastChannel("cnc-nest-pro");
      channelRef.current = ch;
      ch.onmessage = (e: MessageEvent) => handle(e.data as Msg, (m) => ch?.postMessage(m));
    }
    // Ligação direta janela principal ↔ editor (funciona mesmo quando o
    // navegador isola BroadcastChannel/localStorage, ex.: prévia em iframe).
    const onWindowMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      const msg = e.data as Msg;
      if (!msg || msg.app !== SYNC_APP) return;
      const src = e.source as Window | null;
      if (src && src !== window.opener) childWindows.add(src);
      handle(msg, (m) => src?.postMessage(m, window.location.origin));
    };
    window.addEventListener("message", onWindowMessage);
    const hello = { type: "hello", from: tabId.current, app: SYNC_APP };
    ch?.postMessage(hello);
    const opener = window.opener as Window | null;
    let tries = 0;
    const timer = opener
      ? setInterval(() => {
          if (gotRemoteState.current || ++tries > 10 || opener.closed) return clearInterval(timer!);
          try { opener.postMessage(hello, window.location.origin); } catch { /* ignora */ }
        }, 500)
      : null;
    if (opener) { try { opener.postMessage(hello, window.location.origin); } catch { /* ignora */ } }
    return () => {
      if (timer) clearInterval(timer);
      window.removeEventListener("message", onWindowMessage);
      ch?.close();
      channelRef.current = null;
    };
  }, []);
  useEffect(() => {
    if (!hydrated) return;
    if (!broadcastReady.current) {
      // primeira renderização após carregar o rascunho: não transmite
      broadcastReady.current = true;
      fromRemote.current = false;
      return;
    }
    if (fromRemote.current) {
      fromRemote.current = false;
      return;
    }
    const msg = { type: "state", from: tabId.current, state, app: SYNC_APP };
    try {
      channelRef.current?.postMessage(msg);
    } catch {
      /* ignora */
    }
    const targets: Window[] = [];
    const opener = window.opener as Window | null;
    if (opener && !opener.closed) targets.push(opener);
    for (const w of childWindows) {
      if (w.closed) childWindows.delete(w);
      else targets.push(w);
    }
    for (const w of targets) {
      try { w.postMessage(msg, window.location.origin); } catch { /* ignora */ }
    }
  }, [state, hydrated]);

  const pushUndo = useCallback((s: State) => {
    undoStack.current.push({ pieces: s.pieces, nesting: s.nesting });
    if (undoStack.current.length > 50) undoStack.current.shift();
    redoStack.current = [];
    setStackVersion((v) => v + 1);
  }, []);

  const validation = useMemo(
    () => validateProject(state.pieces, state.project.settings, state.tools, state.nesting),
    [state.pieces, state.project.settings, state.tools, state.nesting],
  );

  // Base = lote atual (com edições intencionais do usuário); perda real só se
  // peças do lote não chegarem ao nesting.
  const audit = useMemo(
    () => runAudit(state.pieces, state.pieces, state.nesting),
    [state.pieces, state.nesting],
  );

  const saveToCloud = useCallback(async () => {
    const { saveProject } = await import("@/lib/projects.functions");
    const s = stateRef.current;
    const pieces = [
      ...s.pieces.map((data) => ({ source: "merge" as const, data })),
      ...s.csvPieces.map((data) => ({ source: "csv" as const, data })),
      ...s.jsonPieces.map((data) => ({ source: "json" as const, data })),
    ];
    const res = await saveProject({
      data: {
        id: currentProjectId,
        name: s.project.name || "Projeto sem nome",
        client: s.project.client ?? null,
        projectData: s.project,
        settings: { tools: s.tools, colors: s.colors, files: s.files, versions: s.versions },
        grainYAxisVersion: s.grainYAxisVersion,
        pieces,
        nesting: s.nesting ? { data: s.nesting, stale: s.nestingStale } : null,
      },
    });
    // SALVAR NÃO SIGNIFICA CORTAR: sincroniza reservas a partir do nesting
    // gravado e só então sinaliza salvamento completo.
    setCurrentProjectId(res.id);
    const { reserveProjectOffcuts } = await import("@/lib/offcuts.functions");
    try {
      await reserveProjectOffcuts({ data: { projectId: res.id } });
    } catch (error) {
      if (s.project.replacementOf && s.nesting?.sheets.some((sheet) => sheet.offcutId)) {
        setState((current) => current.project.id === s.project.id && current.nesting === s.nesting
          ? { ...current, nestingStale: true, exportUnlocked: false, exportUnlockReason: "" }
          : current);
      }
      throw error;
    }
    setDirty(false);
  }, [currentProjectId]);

  const createReplacement = useCallback(async (selection: ReplacementSelection) => {
    const source = stateRef.current;
    const replacement = buildReplacementCut(source.project, currentProjectId, source.pieces, selection, crypto.randomUUID());
    const { saveProject } = await import("@/lib/projects.functions");
    const saved = await saveProject({
      data: {
        id: null,
        name: replacement.project.name,
        client: replacement.project.client || null,
        projectData: replacement.project,
        settings: { tools: source.tools, colors: source.colors },
        grainYAxisVersion: source.grainYAxisVersion,
        pieces: replacement.pieces.map((data) => ({ source: "merge", data })),
        nesting: null,
      },
    });
    return { id: saved.id, name: replacement.project.name };
  }, [currentProjectId]);

  const loadFromCloud = useCallback(async (id: string, options?: { generateReplacement?: boolean }) => {
    const previous = stateRef.current;
    const { loadProject } = await import("@/lib/projects.functions");
    const r = await loadProject({ data: { id } });
    const settings = (r.settings ?? {}) as Partial<State>;
    const bySource = (src: string) => r.pieces.filter((p) => p.source === src).map((p) => p.data as unknown as Piece);
    let pieces = bySource("merge");
    let csvPieces = bySource("csv");
    let jsonPieces = bySource("json");
    let nesting = (r.nesting?.data ?? null) as unknown as NestingResult | null;
    if (nesting) nesting = { ...nesting, averageUtilization: areaWeightedUtilization(nesting.sheets) };
    let nestingStale = r.nesting?.stale ?? false;
    const project = r.projectData as unknown as Project;
    if (r.grainYAxisVersion !== 2) {
      pieces = pieces.map(orientPieceToGrainY);
      csvPieces = csvPieces.map(orientPieceToGrainY);
      jsonPieces = jsonPieces.map(orientPieceToGrainY);
      if (nesting && pieces.length) {
        nesting = runNesting(pieces, project.settings);
        nestingStale = false;
      }
    }
    const generate = options?.generateReplacement && project.replacementOf && !nesting && pieces.length > 0;
    const versions = settings.versions ?? [];
    if (generate) {
      const { listOffcuts } = await import("@/lib/offcuts.functions");
      const offcuts = await listOffcuts({ data: { projectId: id } });
      nesting = await nestInBackground({ pieces, settings: project.settings, offcuts });
      nestingStale = false;
      if (stateRef.current !== previous) {
        throw new Error("O projeto aberto mudou durante o cálculo. Abra a reposição novamente.");
      }
    }
    undoStack.current = [];
    redoStack.current = [];
    skipDirty.current = true;
    setState({
      ...initialState(),
      project,
      pieces,
      csvPieces,
      jsonPieces,
      nesting,
      nestingStale,
      tools: settings.tools ?? DEFAULT_TOOLS,
      colors: settings.colors ?? DEFAULT_COLORS,
      files: settings.files ?? [],
      versions: generate && nesting ? [{
        version: project.version,
        createdAt: nesting.createdAt,
        author: project.responsible,
        changes: "Plano inicial de recorte de reposição.",
        pieceCount: nesting.totalPieces,
        sheetCount: nesting.sheets.length,
        utilization: nesting.averageUtilization,
      }, ...versions] : versions,
      grainYAxisVersion: 2,
    });
    setCurrentProjectId(r.id);
    setDirty(Boolean(generate) || r.grainYAxisVersion !== 2);
  }, []);

  const value: Ctx = {
    ...state,
    currentProjectId,
    dirty,
    openLocal: (data) => {
      if (stateRef.current !== state) throw new Error("O projeto mudou durante a leitura. Abra o arquivo novamente.");
      undoStack.current = [];
      redoStack.current = [];
      skipDirty.current = true;
      setState({ ...data, exportUnlocked: false, exportUnlockReason: "" });
      setCurrentProjectId(null);
      setDirty(false);
    },
    saveToCloud,
    loadFromCloud,
    createReplacement,
    newProject: () => {
      undoStack.current = [];
      redoStack.current = [];
      skipDirty.current = true;
      setState(initialState());
      setCurrentProjectId(null);
      setDirty(false);
    },
    validation,
    audit,
    setEnvironmentConstruction: (environmentConstruction) =>
      setState((state) => ({ ...state, project: { ...state.project, environmentConstruction } })),
    setProject: (project) =>
      setState((s) => {
        if (JSON.stringify(s.project) === JSON.stringify(project)) return s;
        const originChanged = (s.project.settings.cnc?.sheetOrigin ?? "bl") !== (project.settings.cnc?.sheetOrigin ?? "bl");
        const geometrySame = nestingGeometryKey(s.project.settings) === nestingGeometryKey(project.settings);
        if (!originChanged && geometrySame) return { ...s, project };
        const offcuts = s.nesting?.sheets.filter((sh) => sh.offcutId).map((sh) => ({ id: sh.offcutId as string, width: sh.width, height: sh.height, material: sh.material ?? "", thickness: sh.thickness ?? 0 })) ?? [];
        const nesting = originChanged && geometrySame && s.nesting && !s.nestingStale
          ? runNesting(s.pieces, project.settings, undefined, offcuts, { advanced: project.settings.nestingQuality !== "fast", timeLimitMs: 6000 })
          : s.nesting;
        return { ...s, project, nesting, nestingStale: originChanged && geometrySame && nesting !== s.nesting ? false : s.nesting !== null, exportUnlocked: false, exportUnlockReason: "" };
      }),
    setPieces: (pieces, source) =>
      setState((s) => {
        pushUndo(s);
        const normalized = pieces.map(orientPieceToGrainY);
        const csvPieces = source === "csv" ? normalized : s.csvPieces;
        const jsonPieces = source === "json" ? normalized : s.jsonPieces;
        const merged = source === "merge" ? normalized : mergeSources(csvPieces, jsonPieces);
        return {
          ...s,
          csvPieces,
          jsonPieces,
          pieces: merged,
          
          nestingStale: s.nesting !== null,
          exportUnlocked: false,
          exportUnlockReason: "",
        };
      }),
    updatePiece: (id, patch) =>
      setState((s) => {
        pushUndo(s);
        return {
          ...s,
          pieces: s.pieces.map((p) => (p.id === id ? { ...p, ...patch } : p)),
          nestingStale: s.nesting !== null,
          exportUnlocked: false,
          exportUnlockReason: "",
        };
      }),
    setGrainGroup: (orderedIds, groupId) => {
      const s = stateRef.current;
      const next = withGrainGroup(s.pieces, orderedIds, groupId, s.project.settings);
      if (next.error) return next.error;
      if (JSON.stringify(next.pieces) === JSON.stringify(s.pieces)) return null;
      pushUndo(s);
      const updated: State = {
        ...s, pieces: next.pieces, nestingStale: s.nesting !== null,
        exportUnlocked: false, exportUnlockReason: "",
      };
      stateRef.current = updated;
      setState(updated);
      return null;
    },
    updateOperation: (pieceId, opId, patch) =>
      setState((s) => {
        pushUndo(s);
        return {
          ...s,
          pieces: s.pieces.map((p) =>
            p.id === pieceId
              ? { ...p, operations: p.operations.map((o) => (o.id === opId ? { ...o, ...patch } : o)) }
              : p,
          ),
          nestingStale: s.nesting !== null,
        };
      }),
    addOperation: (pieceId, op) =>
      setState((s) => {
        pushUndo(s);
        return {
          ...s,
          pieces: s.pieces.map((p) => (p.id === pieceId ? { ...p, operations: [...p.operations, op] } : p)),
          nestingStale: s.nesting !== null,
        };
      }),
    addOperationToMatchingPieces: (pieceId, op, scope) =>
      setState((s) => {
        const applied = applyOperationToPieces(s.pieces, pieceId, op, scope, () => `manual_op_${crypto.randomUUID()}`);
        if (!applied.added) return s;
        pushUndo(s);
        return {
          ...s,
          pieces: applied.pieces,
          nestingStale: s.nesting !== null,
          exportUnlocked: false,
          exportUnlockReason: "",
        };
      }),
    addOperationsToMatchingPieces: (pieceId, operations, scope) =>
      setState((s) => {
        const applied = applyOperationsToPieces(s.pieces, pieceId, operations, scope, () => `manual_op_${crypto.randomUUID()}`);
        if (!applied.added) return s;
        pushUndo(s);
        return {
          ...s,
          pieces: applied.pieces,
          nestingStale: s.nesting !== null,
          exportUnlocked: false,
          exportUnlockReason: "",
        };
      }),
    removeOperation: (pieceId, opId) =>
      setState((s) => {
        pushUndo(s);
        return {
          ...s,
          pieces: s.pieces.map((p) =>
            p.id === pieceId ? { ...p, operations: p.operations.filter((o) => o.id !== opId) } : p,
          ),
          nestingStale: s.nesting !== null,
        };
      }),
    addPiece: (piece) =>
      setState((s) => {
        pushUndo(s);
        return { ...s, pieces: s.pieces.concat(piece), nestingStale: s.nesting !== null };
      }),
    removePiece: (id) =>
      setState((s) => {
        pushUndo(s);
        return { ...s, pieces: s.pieces.filter((p) => p.id !== id), nestingStale: s.nesting !== null };
      }),
    
    setTools: (tools) => setState((s) => ({ ...s, tools })),
    setColors: (colors) => setState((s) => ({ ...s, colors })),
    registerFile: (f) =>
      setState((s) => ({ ...s, files: [{ ...f, at: new Date().toISOString() }, ...s.files].slice(0, 20) })),
    reprocess: async (onProgress, offcuts = [], signal) => {
      const snapshot = stateRef.current;
      const result = await nestInBackground({
        pieces: snapshot.pieces, settings: snapshot.project.settings, offcuts,
      }, onProgress, signal);
      const isCurrent = (current: State) => current.pieces === snapshot.pieces &&
        current.project === snapshot.project && current.nesting === snapshot.nesting;
      if (!isCurrent(stateRef.current)) {
        throw new Error("O projeto mudou durante o cálculo. Gere o plano atualizado.");
      }
      if (signal?.aborted && snapshot.nesting && !snapshot.nestingStale &&
          snapshot.nesting.sheets.every((sh) => !sh.offcutId || offcuts.some((o) => o.id === sh.offcutId)) &&
          compareNestingPlans(snapshot.nesting, result, snapshot.pieces, snapshot.project.settings) <= 0) return;
      setState((s) => {
        if (!isCurrent(s)) return s;
        pushUndo(s);
        const version = s.project.version + 1;
        return {
          ...s,
          nesting: result,
          nestingStale: false,
          exportUnlocked: false,
          exportUnlockReason: "",
          project: { ...s.project, version },
          versions: [
            {
              version,
              createdAt: new Date().toISOString(),
              author: s.project.responsible,
              changes: "Reprocessamento completo: validação, geometria, nesting, auditoria e DXF.",
              pieceCount: result.totalPieces,
              sheetCount: result.sheets.length,
              utilization: result.averageUtilization,
            },
            ...s.versions,
          ].slice(0, 30),
        };
      });
      onProgress?.("Plano conferido", 100);
    },
    beginDrag: () => pushUndo(stateRef.current),
    movePlaced: (instanceId, x, y, ignoreCollision = false, recordUndo = true) => {
      const s = stateRef.current;
      if (!s.nesting) return false;
      const sh = s.nesting.sheets.find((q) => q.items.some((i) => i.instanceId === instanceId));
      if (!sh) return false;
      const target = sh.items.find((i) => i.instanceId === instanceId)!;
      if (s.pieces.some((p) => p.id === target.pieceId && p.grainGroup)) return false;
      const spec = specForThickness({ ...s.project.settings.sheet, width: sh.width, height: sh.height }, sh.thickness);
      let nx = x;
      let ny = y;
      if (ignoreCollision) {
        nx = Math.min(Math.max(0, x), Math.max(0, sh.width - target.width));
        ny = Math.min(Math.max(0, y), Math.max(0, sh.height - target.height));
      } else if (!canPlaceAt(spec, sh.items, target, x, y, s.pieces, s.project.settings)) {
        // Deslizar: mantém o eixo livre quando o outro colide, evitando "travar" no arraste.
        if (canPlaceAt(spec, sh.items, target, x, target.y, s.pieces, s.project.settings)) ny = target.y;
        else if (canPlaceAt(spec, sh.items, target, target.x, y, s.pieces, s.project.settings)) nx = target.x;
        else return false;
        if (nx === target.x && ny === target.y) return false;
      }
      if (recordUndo) pushUndo(s);
      const sheets = s.nesting.sheets.map((q) =>
        q.index === sh.index
          ? { ...q, items: q.items.map((i) => (i.instanceId === instanceId ? { ...i, x: nx, y: ny } : i)) }
          : q,
      );
      const next: State = { ...s, nesting: { ...s.nesting, sheets }, nestingStale: s.nestingStale, exportUnlocked: false, exportUnlockReason: "" };
      stateRef.current = next;
      setState(next);
      return true;
    },
    movePlacedToSheet: (instanceId, targetSheetIndex, ignoreCollision = false) => {
      const s = stateRef.current;
      if (!s.nesting) return "Nenhum plano de corte gerado.";
      const source = s.nesting.sheets.find((sh) => sh.items.some((i) => i.instanceId === instanceId));
      const target = s.nesting.sheets.find((sh) => sh.index === targetSheetIndex);
      if (!source || !target) return "Peça não encontrada no plano de corte.";
      if (source.index === target.index) return "A peça já está nesta chapa.";
      const item = source.items.find((i) => i.instanceId === instanceId)!;
      const piece = s.pieces.find((p) => p.id === item.pieceId);
      if (piece?.grainGroup) return "A peça pertence a um grupo de veio. Desagrupe antes de mover.";
      const pieceThickness = piece?.thickness ?? source.thickness;
      const pieceMaterial = piece?.material ?? source.material;
      if (target.thickness != null && pieceThickness != null && Math.abs(target.thickness - pieceThickness) > 0.01)
        return `Espessura incompatível: peça ${pieceThickness} mm × chapa ${target.thickness} mm.`;
      const norm = (v: string) => v.trim().toLowerCase();
      if (target.material && pieceMaterial && norm(target.material) !== norm(pieceMaterial))
        return `Material incompatível: peça ${pieceMaterial} × chapa ${target.material}.`;
      const spec = specForThickness({ ...s.project.settings.sheet, width: target.width, height: target.height }, target.thickness);
      const spot = findFreeSpot(spec, target.items, item, ignoreCollision, s.pieces, s.project.settings);
      if (!spot) return "Sem espaço livre na chapa de destino.";
      pushUndo(s);
      const sheets = s.nesting.sheets.map((sh) => {
        if (sh.index === source.index) return withStats({ ...sh, items: sh.items.filter((i) => i.instanceId !== instanceId) }, s.pieces);
        if (sh.index === target.index) return withStats({ ...sh, items: [...sh.items, { ...item, x: spot.x, y: spot.y }] }, s.pieces);
        return sh;
      });
      const totalPieces = sheets.reduce((n, sh) => n + sh.items.length, 0);
      const averageUtilization = areaWeightedUtilization(sheets);
      const next: State = {
        ...s,
        nesting: { ...s.nesting, sheets, totalPieces, averageUtilization },
        nestingStale: s.nestingStale,
        exportUnlocked: false,
        exportUnlockReason: "",
      };
      stateRef.current = next;
      setState(next);
      return null;
    },
    rotatePlaced: (instanceId, ignoreCollision = false) => {
      const s = stateRef.current;
      if (!s.nesting) return "Nenhum plano de corte gerado.";
      const sh = s.nesting.sheets.find((q) => q.items.some((i) => i.instanceId === instanceId));
      if (!sh) return "Peça não encontrada no plano de corte.";
      const item = sh.items.find((i) => i.instanceId === instanceId)!;
      const piece = s.pieces.find((p) => p.id === item.pieceId);
      if (!piece) return "Peça não encontrada.";
      if (piece.grainGroup) return "A peça pertence a um grupo de veio. Desagrupe antes de girar.";
      const rotation = nextAllowedRotation(item.rotation, piece, s.project.settings);
      if (rotation === item.rotation) return piece.rotationLocked ? "Rotação travada nesta peça." : "Rotação desativada nas configurações.";
      const quarterTurn = Math.abs(rotation - item.rotation) % 180 === 90;
      // Gira em torno do centro e recua para dentro da chapa quando passa da margem.
      const w = quarterTurn ? item.height : item.width;
      const h = quarterTurn ? item.width : item.height;
      const spec = specForThickness({ ...s.project.settings.sheet, width: sh.width, height: sh.height }, sh.thickness);
      const m = ignoreCollision ? 0 : spec.margin;
      const clamp = (v: number, size: number, total: number) => Math.min(Math.max(m, v), Math.max(m, total - m - size));
      const cx = clamp(item.x + (item.width - w) / 2, w, sh.width);
      const cy = clamp(item.y + (item.height - h) / 2, h, sh.height);
      let candidate: PlacedPiece = { ...item, rotation, width: w, height: h, x: cx, y: cy };
      if (!ignoreCollision && !canPlaceAt(spec, sh.items, candidate, cx, cy, s.pieces, s.project.settings)) {
        const alt = { ...candidate, x: clamp(item.x, w, sh.width), y: clamp(item.y, h, sh.height) };
        if (canPlaceAt(spec, sh.items, alt, alt.x, alt.y, s.pieces, s.project.settings)) candidate = alt;
        else return "Sem espaço para girar aqui — afaste a peça ou desligue a colisão.";
      }
      pushUndo(s);
      const sheets = s.nesting.sheets.map((q) =>
        q.index === sh.index ? { ...q, items: q.items.map((i) => (i.instanceId === instanceId ? candidate : i)) } : q,
      );
      const next: State = { ...s, nesting: { ...s.nesting, sheets }, nestingStale: s.nestingStale, exportUnlocked: false, exportUnlockReason: "" };
      stateRef.current = next;
      setState(next);
      return null;
    },
    deletePlaced: (instanceId) =>
      setState((s) => {
        if (!s.nesting) return s;
        const item = s.nesting.sheets.flatMap((sh) => sh.items).find((p) => p.instanceId === instanceId);
        if (s.pieces.some((p) => p.id === item?.pieceId && p.grainGroup)) return s;
        pushUndo(s);
        const sheets = s.nesting.sheets.map((sh) => sh.items.some((i) => i.instanceId === instanceId)
          ? withStats({ ...sh, items: sh.items.filter((i) => i.instanceId !== instanceId) }, s.pieces)
          : sh);
        return {
          ...s,
          nesting: { ...s.nesting, sheets, totalPieces: sheets.reduce((n, sh) => n + sh.items.length, 0),
            averageUtilization: areaWeightedUtilization(sheets) },
          nestingStale: true,
          exportUnlocked: false,
          exportUnlockReason: "",
        };
      }),
    undo: () =>
      setState((s) => {
        const prev = undoStack.current.pop();
        if (!prev) return s;
        redoStack.current.push({ pieces: s.pieces, nesting: s.nesting });
        setStackVersion((v) => v + 1);
        return { ...s, pieces: prev.pieces, nesting: prev.nesting };
      }),
    redo: () =>
      setState((s) => {
        const next = redoStack.current.pop();
        if (!next) return s;
        undoStack.current.push({ pieces: s.pieces, nesting: s.nesting });
        setStackVersion((v) => v + 1);
        return { ...s, pieces: next.pieces, nesting: next.nesting };
      }),
    canUndo: undoStack.current.length > 0 && stackVersion >= 0,
    canRedo: redoStack.current.length > 0,
    unlockExport: (reason) =>
      setState((s) => ({ ...s, exportUnlocked: true, exportUnlockReason: reason })),
    setOcrReport: (ocrReport) => setState((s) => ({ ...s, ocrReport })),
    loadDemo: () => {
      void import("./demo").then(async ({ DEMO_CSV, DEMO_JSON }) => {
        const { parseCsv, csvToPieces, autoMapHeaders, parseProjectJson } = await import("./parser");
        const table = parseCsv(DEMO_CSV);
        const csvPieces = csvToPieces(table, autoMapHeaders(table.headers), "demo_pecas.csv");
        const { pieces: jsonPieces } = parseProjectJson(DEMO_JSON, "demo_operacoes.json");
        setState((s) => ({
          ...s,
          csvPieces,
          jsonPieces,
          pieces: mergeSources(csvPieces, jsonPieces),
          
          nesting: null,
          nestingStale: true,
          files: [
            { name: "demo_pecas.csv", kind: "CSV", size: DEMO_CSV.length, at: new Date().toISOString() },
            { name: "demo_operacoes.json", kind: "JSON", size: DEMO_JSON.length, at: new Date().toISOString() },
          ],
        }));
      });
    },
    reset: () => {
      undoStack.current = [];
      redoStack.current = [];
      skipDirty.current = true;
      setState(initialState());
      setCurrentProjectId(null);
      setDirty(false);
    },
  };

  return <CncContext.Provider value={value}>{children}</CncContext.Provider>;
}

/** Recalcula área usada e aproveitamento de uma chapa após alteração manual. */
function withStats(sheet: NestedSheet, pieces: Piece[] = []): NestedSheet {
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const usedArea = sheet.items.reduce((n, i) => n + (byId.get(i.pieceId) ? actualArea(byId.get(i.pieceId) as Piece) : i.width * i.height), 0);
  return {
    ...sheet,
    usedArea,
    utilization: sheet.usableArea > 0 ? (usedArea / sheet.usableArea) * 100 : 0,
  };
}

/** Procura a primeira posição livre (varredura em grade) para a peça na chapa de destino. */
function findFreeSpot(
  sheetSpec: Project["settings"]["sheet"],
  items: PlacedPiece[],
  item: PlacedPiece,
  ignoreCollision: boolean,
  pieces: Piece[],
  settings: Project["settings"],
): { x: number; y: number } | null {
  const m = sheetSpec.margin;
  const g = sheetSpec.gap;
  const maxX = sheetSpec.width - m - item.width;
  const maxY = sheetSpec.height - m - item.height;
  if (maxX < m - 1e-6 || maxY < m - 1e-6) return ignoreCollision ? { x: m, y: m } : null;
  const others = items.filter((p) => p.instanceId !== item.instanceId);
  // Candidatos exatos: margem, encostado (com GAP) à direita/acima de cada peça e aos limites finais.
  const xs = new Set<number>([m, maxX]);
  const ys = new Set<number>([m, maxY]);
  for (const p of others) {
    xs.add(p.x + p.width + g);
    xs.add(p.x - g - item.width);
    ys.add(p.y + p.height + g);
    ys.add(p.y - g - item.height);
  }
  const cx = [...xs].filter((x) => x >= m - 1e-6 && x <= maxX + 1e-6).sort((a, b) => a - b);
  const cy = [...ys].filter((y) => y >= m - 1e-6 && y <= maxY + 1e-6).sort((a, b) => a - b);
  for (const y of cy) {
    for (const x of cx) {
      if (canPlaceAt(sheetSpec, others, item, x, y, pieces, settings)) return { x, y };
    }
  }
  return ignoreCollision ? { x: m, y: m } : null;
}

/**
 * Mescla CSV (dimensões/quantidades) com JSON (operações), sem sobrescrever
 * valores divergentes: o CSV é a base e as operações do JSON são anexadas.
 */
export function mergeSources(csv: Piece[], json: Piece[]): Piece[] {
  if (!csv.length) return json;
  if (!json.length) return csv;
  const byCode = new Map(json.map((p) => [p.code.trim().toUpperCase(), p]));
  const merged = csv.map((c) => {
    const j = byCode.get(c.code.trim().toUpperCase());
    if (!j) return c;
    return {
      ...c,
      face: c.face === "unknown" ? j.face : c.face,
      operations: j.operations.map((o) => ({ ...o, pieceId: c.id })),
      ...(j.rhexEdgeHoles ? { rhexEdgeHoles: j.rhexEdgeHoles } : {}),
      origin: { ...c.origin, jsonPath: j.origin.jsonPath },
    };
  });
  const extra = json.filter((j) => !csv.some((c) => c.code.trim().toUpperCase() === j.code.trim().toUpperCase()));
  return [...merged, ...extra];
}

export function useCnc(): Ctx {
  const ctx = useContext(CncContext);
  if (!ctx) throw new Error("useCnc deve ser usado dentro de CncProvider");
  return ctx;
}

/** Parâmetros que alteram o encaixe (exceto ponto zero, tratado à parte). */
export function nestingGeometryKey(settings: NestSettings): string {
  return JSON.stringify({ sheet: settings.sheet, allowRotation: settings.allowRotation, grainMandatory: settings.grainMandatory });
}
