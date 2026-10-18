import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  approvedSheetFace, DEFAULT_FACE_MACHINING, faceApprovalFingerprint,
  faceSheetKey, summarizeSheetFaces, type FaceMachiningSettings, type MachiningFace,
} from "@/lib/cnc/face-policy";
import type { NestedSheet, Piece, ProjectSettings } from "@/lib/cnc/types";

interface Props {
  sheet: NestedSheet;
  pieces: Piece[];
  settings: ProjectSettings;
  onUpdate: (policy: FaceMachiningSettings) => void;
}

export function FaceMachiningPanel({ sheet, pieces, settings, onUpdate }: Props) {
  const policy = settings.faceMachining;
  const selectedPolicy = policy ?? DEFAULT_FACE_MACHINING;
  const summary = summarizeSheetFaces(sheet, pieces, policy);
  const approval = approvedSheetFace(sheet, pieces, settings);
  const key = faceSheetKey(sheet);
  const [operator, setOperator] = useState("");
  const [reason, setReason] = useState("");
  const [physicalConfirmed, setPhysicalConfirmed] = useState(false);
  const [fixationConfirmed, setFixationConfirmed] = useState(false);
  const [ackDiscard, setAckDiscard] = useState(false);

  // Uma alteração nas peças, na ferramenta, no nesting ou na política exige
  // conferência física nova, mesmo quando o índice da chapa permanece igual.
  const fingerprint = faceApprovalFingerprint(sheet, pieces, settings);
  useEffect(() => {
    setOperator("");
    setReason("");
    setPhysicalConfirmed(false);
    setFixationConfirmed(false);
    setAckDiscard(false);
  }, [fingerprint]);

  const updatePolicy = (next: FaceMachiningSettings) => {
    // Sempre invalidar confirmações anteriores após decisão de configuração.
    onUpdate({ ...next, approvals: {} });
    setPhysicalConfirmed(false);
    setFixationConfirmed(false);
    setAckDiscard(false);
  };
  const chooseFace = (face: MachiningFace) => {
    updatePolicy({
      ...selectedPolicy,
      selectedFaceBySheet: { ...selectedPolicy.selectedFaceBySheet, [key]: face },
    });
  };
  const confirm = () => {
    if (!policy || !summary.selectedFace) return toast.error("Selecione uma face de usinagem.");
    if (summary.unknownCount) return toast.error("Revise todas as operações com face desconhecida.");
    if (summary.selectedFace === "BOTTOM")
      return toast.error("A virada física da face inferior ainda não está homologada. A exportação permanece bloqueada.");
    if (operator.trim().length < 3) return toast.error("Informe o responsável pela confirmação (mínimo 3 caracteres).");
    if (!physicalConfirmed || !fixationConfirmed)
      return toast.error("Confirme a superfície realmente exposta, o zero e a fixação da chapa.");
    if (policy.secondaryPolicy === "DESCARTAR_DA_FABRICACAO" && summary.secondary.length > 0 &&
        (!ackDiscard || reason.trim().length < 8))
      return toast.error("Para dispensar operações, confirme a lista e informe justificativa de pelo menos 8 caracteres.");
    if (summary.suggestedFace && summary.suggestedFace !== summary.selectedFace && reason.trim().length < 8)
      return toast.error("Informe a justificativa para substituir a face sugerida.");
    const approvalSettings: ProjectSettings = { ...settings, faceMachining: policy };
    onUpdate({
      ...policy,
      approvals: {
        ...policy.approvals,
        [key]: {
          fingerprint: faceApprovalFingerprint(sheet, pieces, approvalSettings),
          selectedFace: summary.selectedFace,
          policy: policy.secondaryPolicy,
          operator: operator.trim(),
          reason: reason.trim(),
          physicalSideConfirmed: true,
          fixturesConfirmed: true,
          approvedAt: new Date().toISOString(),
        },
      },
    });
    toast.success("Confirmação registrada. A liberação final ainda depende de todas as verificações CNC.");
  };
  return (
    <section className="border-b border-border bg-card px-4 py-3 text-sm" aria-label="Preparação por face da chapa">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold">Preparação por chapa — faces de usinagem</h3>
          <p className="text-xs text-muted-foreground">
            Superior: {summary.topCount} · Inferior: {summary.bottomCount} · Desconhecida: {summary.unknownCount} ·
            sugestão: {summary.suggestedFace ?? "empate (escolha obrigatória)"}
          </p>
        </div>
        {!policy && <button type="button" onClick={() => updatePolicy({ ...DEFAULT_FACE_MACHINING })}
          className="rounded border border-primary px-3 py-1.5 font-semibold text-primary">
          Ativar política por projeto
        </button>}
      </div>
      {policy ? <>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="flex flex-col gap-1 text-xs">
            <span>Modo de seleção</span>
            <select aria-label="Modo de seleção de face" className="rounded border border-input bg-background p-2"
              value={policy.selectionMode} onChange={(e) => {
                const mode = e.target.value as FaceMachiningSettings["selectionMode"];
                updatePolicy({ ...policy, selectionMode: mode,
                  selectedFaceBySheet: mode === "MAIOR_QUANTIDADE" ? {} : policy.selectedFaceBySheet });
              }}>
              <option value="MAIOR_QUANTIDADE">Automática pela maioria</option>
              <option value="MANUAL_POR_CHAPA">Manual por chapa</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span>Face principal desta chapa</span>
            <select aria-label="Face principal da chapa" className="rounded border border-input bg-background p-2"
              value={summary.selectedFace ?? ""} onChange={(e) => {
                if (e.target.value === "TOP" || e.target.value === "BOTTOM") chooseFace(e.target.value);
              }}>
              <option value="">Selecione (empate)</option>
              <option value="TOP">Superior (TOP)</option>
              <option value="BOTTOM">Inferior (BOTTOM)</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs sm:col-span-2">
            <span>Face secundária — decisão para o projeto</span>
            <select aria-label="Política da face secundária" className="rounded border border-input bg-background p-2"
              value={policy.secondaryPolicy} onChange={(e) => updatePolicy({
                ...policy, secondaryPolicy: e.target.value as FaceMachiningSettings["secondaryPolicy"],
              })}>
              <option value="FABRICAR_POSTERIORMENTE">Fabricar posteriormente (pendente)</option>
              <option value="DESCARTAR_DA_FABRICACAO">Dispensar da fabricação mediante confirmação</option>
            </select>
          </label>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Face ativa: {summary.active.length} operações · secundária: {summary.secondary.length} operações. O corte externo
          é comum e não entra na contagem. Não misture faces no mesmo TAP.
        </p>
        {summary.unknownCount > 0 && <p role="alert" className="mt-2 text-xs font-semibold text-critical">
          {summary.unknownCount} operação(ões) com face desconhecida — exportação bloqueada até revisão.
        </p>}
        {summary.selectedFace === "BOTTOM" && <p role="alert" className="mt-2 rounded border border-warning/40 bg-warning/10 p-2 text-xs text-warning">
          Face inferior sugerida/selecionada. A seleção foi registrada, mas a exportação permanece BLOQUEADA.
          É necessário homologar a virada real da chapa, o ponto zero, os arcos, as fixações e o pós-processador.
        </p>}
        {summary.secondary.length > 0 && <details className="mt-2 rounded border border-border px-3 py-2">
          <summary className="cursor-pointer text-xs font-medium">
            Conferir {summary.secondary.length} operação(ões) secundária(s) — {policy.secondaryPolicy === "FABRICAR_POSTERIORMENTE" ? "pendentes" : "dispensadas"}
          </summary>
          <ul className="mt-2 max-h-36 space-y-1 overflow-y-auto text-xs">
            {summary.secondary.map((op) => <li key={`${op.instanceId}:${op.operationId}`}>
              {op.pieceCode} · instância {op.instanceId} · {op.type} · {op.face} · {op.operationId} ·
              {op.depth ?? "sem profundidade"} mm — {op.status}
            </li>)}
          </ul>
        </details>}
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-xs">
            <span>Responsável pela preparação</span>
            <input value={operator} onChange={(e) => setOperator(e.target.value)}
              placeholder="Nome do operador" className="rounded border border-input bg-background p-2" />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span>Motivo (obrigatório para dispensa ou mudança da sugestão)</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)}
              placeholder="Justificativa técnica" className="rounded border border-input bg-background p-2" />
          </label>
        </div>
        <div className="mt-3 flex flex-col gap-2 text-xs">
          <label className="flex items-start gap-2"><input type="checkbox" checked={physicalConfirmed}
            onChange={(e) => setPhysicalConfirmed(e.target.checked)} /> Confirmei qual face está fisicamente voltada para o cabeçote.</label>
          <label className="flex items-start gap-2"><input type="checkbox" checked={fixationConfirmed}
            onChange={(e) => setFixationConfirmed(e.target.checked)} /> Conferi o ponto zero, a orientação, a espessura e a fixação desta chapa.</label>
          {policy.secondaryPolicy === "DESCARTAR_DA_FABRICACAO" && summary.secondary.length > 0 &&
            <label className="flex items-start gap-2"><input type="checkbox" checked={ackDiscard}
              onChange={(e) => setAckDiscard(e.target.checked)} /> Conferi a lista e assumo a decisão de dispensar as operações secundárias.</label>}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" onClick={confirm} disabled={summary.selectedFace !== "TOP" || summary.unknownCount > 0}
            className="rounded bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-40">
            Confirmar preparação desta chapa
          </button>
          <span className={approval ? "text-xs font-semibold text-success" : "text-xs text-warning"}>
            {approval ? `Confirmada por ${approval.operator} em ${approval.approvedAt}` :
              "Sem confirmação válida para o plano atual"}
          </span>
        </div>
      </> : <p className="mt-2 text-xs text-warning">
        Política de faces ainda não ativada. A versão legada continua bloqueando usinagens de face inferior.
      </p>}
    </section>
  );
}
