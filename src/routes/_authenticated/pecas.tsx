import { importPieceFiles } from "@/lib/cnc/piece-file";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/cnc/AppShell";
import { fmt } from "@/lib/cnc/geometry";
import { openPieceEditor, useCnc } from "@/lib/cnc/store";
import { grainGroupError, grainGroupErrors, grainGroupsOf } from "@/lib/cnc/grain-groups";
import type { GrainDirection, Piece } from "@/lib/cnc/types";
import { Inp, Num, StatusTag, TapeCell } from "@/components/cnc/PieceEditor";
import { ReplacementCutDialog } from "@/components/cnc/ReplacementCutDialog";

export { StatusTag };

export const Route = createFileRoute("/_authenticated/pecas")({
  validateSearch:(search:Record<string,unknown>)=>({
    pieceId:typeof search["pieceId"]==="string"?search["pieceId"]:undefined,
    operationId:typeof search["operationId"]==="string"?search["operationId"]:undefined,
  }),
  head: () => ({
    meta: [
      { title: "Peças importadas — CNC NEST PRO" },
      {
        name: "description",
        content: "Lista das peças importadas com dimensões, material, veio, fitas e operações; edição em janela separada.",
      },
      { property: "og:title", content: "Peças importadas — CNC NEST PRO" },
      { property: "og:description", content: "Revise as peças e abra o editor em uma janela separada." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PecasPage,
});

const openEditor = openPieceEditor;

function PecasPage() {
  const { pieces, addPiece, setGrainGroup, project, currentProjectId, validation } = useCnc();
  const [selectedGrainIds, setSelectedGrainIds] = useState<string[]>([]);
  const grainGroups = useMemo(() => grainGroupsOf(pieces), [pieces]);
  const grainErrors = useMemo(() => grainGroupErrors(pieces, project.settings), [pieces, project.settings]);
  const grainLabels = useMemo(() => new Map(grainGroups.flatMap((group, index) =>
    group.pieces.map((piece, position) => [piece.id, `G${index + 1} · ${position + 1}/${group.pieces.length}`] as const))), [grainGroups]);
  const grainSelectionPieces = selectedGrainIds.flatMap((id) => {
    const piece = pieces.find((p) => p.id === id);
    return piece ? [piece] : [];
  });
  const grainSelectionError = selectedGrainIds.length >= 2
    ? grainGroupError(grainSelectionPieces, project.settings) : null;
  const toggleGrainSelection = (id: string, checked: boolean) =>
    setSelectedGrainIds((previous) => checked
      ? previous.includes(id) ? previous : [...previous, id]
      : previous.filter((candidate) => candidate !== id));
  const applyGroup = (ids: string[], groupId: string | null) => {
    const error = setGrainGroup(ids, groupId);
    if (error) { toast.error(error); return false; }
    toast.success(groupId ? "Grupo de veio salvo. Reprocesse o nesting." : "Grupo de veio removido. Reprocesse o nesting.");
    return true;
  };
  const createGrainGroup = () => {
    if (selectedGrainIds.length < 2) { toast.error("Selecione pelo menos duas peças."); return; }
    if (applyGroup(selectedGrainIds, `grain_${crypto.randomUUID()}`)) setSelectedGrainIds([]);
  };
  const reorderGrainGroup = (id: string, orderedIds: string[]) => {
    const error = setGrainGroup(orderedIds, id);
    if (error) toast.error(error);
    else toast.message("Ordem do grupo atualizada. Reprocesse o nesting.");
  };
  const {pieceId:requestedPieceId,operationId:requestedOperationId}=Route.useSearch();
  const [importing, setImporting] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [filter, setFilter] = useState("");
  const [adding, setAdding] = useState(false);
  const selectedPiece=pieces.find(p=>p.id===requestedPieceId);
  useEffect(()=>{
    if(selectedPiece)setFilter(selectedPiece.code);
  },[requestedPieceId]);

  const filtered = useMemo(
    () =>
      pieces.filter(
        (p) =>
          !filter ||
          p.code.toLowerCase().includes(filter.toLowerCase()) ||
          p.name.toLowerCase().includes(filter.toLowerCase()),
      ),
    [pieces, filter],
  );

  return (
    <div className="pecas-page">
      <PageHeader
        title="Peças"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <input hidden ref={fileInput} type="file" multiple accept=".ncppeca" aria-label="Arquivos de peças Nestor"
              disabled={importing}
              onChange={async (event) => {
                const input = event.currentTarget;
                const files = Array.from(input.files ?? []);
                input.value = "";
                if (!files.length) return;
                setImporting(true);
                try {
                  const batch = await importPieceFiles(files, pieces);
                  if (fileInput.current !== input) return;
                  addPiece(batch);
                  setFilter(batch.length === 1 ? batch[0]!.code : "");
                  const message = batch.length === 1
                    ? `Peça ${batch[0]!.code} importada.`
                    : `${batch.length} peças importadas.`;
                  toast.success(`${message} Reprocesse o nesting.`);
                } catch (error) {
                  if (fileInput.current === input) toast.error("Nenhuma peça foi importada.", {
                    description: error instanceof Error ? error.message : "Falha na leitura dos arquivos.",
                  });
                } finally {
                  setImporting(false);
                }
              }}
              key={currentProjectId ?? project.id}
            />
            <button type="button" disabled={importing} onClick={() => fileInput.current?.click()}
              title="Adicionar uma ou várias peças de outros projetos (.ncppeca)"
              className="rounded border border-accent bg-accent/10 px-3 py-1.5 text-xs font-medium text-accent hover:bg-accent/20 disabled:opacity-50">
              {importing ? "Importando…" : "Importar peças Nestor"}
            </button>
            <ReplacementCutDialog key={currentProjectId ?? project.id} />
            <input
              placeholder="Filtrar por código ou nome"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className="w-56 rounded border border-input bg-card px-2 py-1.5 text-sm outline-none focus:border-ring"
            />
            <button
              onClick={() => setAdding((v) => !v)}
              className="rounded border border-accent bg-accent/10 px-3 py-1.5 text-xs font-medium text-accent hover:bg-accent/20"
            >
              {adding ? "Cancelar" : "+ Adicionar peça"}
            </button>
          </div>
        }
      />

      {adding && (
        <AddPieceForm
          existingCodes={pieces.map((p) => p.code.trim().toUpperCase())}
          defaultThickness={pieces[0]?.thickness ?? null}
          defaultMaterial={pieces[0]?.material ?? ""}
          onCancel={() => setAdding(false)}
          onAdd={(piece) => {
            addPiece(piece);
            setAdding(false);
            toast.success(`Peça ${piece.code} adicionada. Reprocesse o nesting.`);
          }}
        />
      )}

      <section className="panel mb-3 space-y-3 p-3" aria-label="Grupos de peças para alinhamento dos veios">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold text-sm">Grupos de veio</h2>
            <p className="text-xs text-muted-foreground">
              Marque as peças na sequência desejada (1, 2, 3...). O nesting mantém o grupo unido,
              alinhado e na mesma chapa, com o GAP original entre as peças.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">{selectedGrainIds.length} selecionada(s)</span>
            <button type="button" onClick={() => setSelectedGrainIds([])}
              disabled={!selectedGrainIds.length}
              className="rounded border border-border px-2 py-1 text-xs disabled:opacity-40">Limpar seleção</button>
            <button type="button" onClick={createGrainGroup}
              disabled={selectedGrainIds.length < 2 || !!grainSelectionError}
              className="rounded border border-accent bg-accent/10 px-3 py-1 text-xs font-semibold text-accent disabled:opacity-40">
              Criar grupo de veio
            </button>
          </div>
        </div>
        {selectedGrainIds.length > 0 && (
          <div className="flex flex-wrap gap-1.5 text-xs" aria-label="Ordem das peças selecionadas">
            {selectedGrainIds.map((id, index) => {
              const piece = pieces.find((p) => p.id === id);
              return <span key={id} className="rounded border border-border bg-secondary px-2 py-1">
                {index + 1}. {piece?.code ?? "Peça removida"}
              </span>;
            })}
          </div>
        )}
        {grainSelectionError && <p role="alert" className="text-xs text-warning">{grainSelectionError}</p>}
        {grainGroups.map((group, i) => (
          <div key={group.id} className="space-y-1.5 rounded border border-border p-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold">Grupo {i + 1} · {group.pieces[0]?.material} · {group.pieces.length} peças</span>
              <button type="button" className="rounded border border-border px-2 py-1 text-xs hover:bg-secondary"
                onClick={() => applyGroup(group.pieces.map((p) => p.id), null)}>Desagrupar</button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {group.pieces.map((piece, index) => (
                <div key={piece.id} className="flex items-center gap-1 rounded border border-border bg-secondary px-2 py-1 text-xs">
                  <span>{index + 1}. {piece.code}</span>
                  <button type="button" aria-label={`Subir ${piece.code} no grupo`}
                    title="Mover peça para o início da sequência" disabled={index === 0}
                    className="px-1 disabled:opacity-30"
                    onClick={() => {
                      const ids = group.pieces.map((p) => p.id);
                      [ids[index - 1], ids[index]] = [ids[index]!, ids[index - 1]!];
                      reorderGrainGroup(group.id, ids);
                    }}>↑</button>
                  <button type="button" aria-label={`Descer ${piece.code} no grupo`}
                    title="Mover peça para o fim da sequência" disabled={index === group.pieces.length - 1}
                    className="px-1 disabled:opacity-30"
                    onClick={() => {
                      const ids = group.pieces.map((p) => p.id);
                      [ids[index], ids[index + 1]] = [ids[index + 1]!, ids[index]!];
                      reorderGrainGroup(group.id, ids);
                    }}>↓</button>
                </div>
              ))}
            </div>
            {group.pieces.some((piece) => grainErrors.has(piece.id)) && (
              <p role="alert" className="text-xs text-critical">
                {grainErrors.get(group.pieces[0]!.id)} O grupo não será posicionado até corrigir a configuração.
              </p>
            )}
          </div>
        ))}
        <p className="text-xs text-muted-foreground">
          Apenas peças retangulares com quantidade 1, mesmo material, espessura e eixo de veio.
          Caso o grupo não caiba inteiro, o sistema informa as peças não posicionadas.
        </p>
      </section>

      {selectedPiece&&requestedOperationId&&(
        <div role="status" className="mx-3 mb-3 flex flex-wrap items-center justify-between gap-2 rounded border border-warning/50 bg-warning/5 p-3 text-xs">
          <span>
            Pendência selecionada: <strong>peça {selectedPiece.code}</strong>,
            operação <strong>{requestedOperationId}</strong>.
          </span>
          <button type="button" onClick={()=>openEditor(selectedPiece.id,requestedOperationId)}
            className="rounded border border-accent px-3 py-1.5 font-semibold text-accent hover:bg-accent/10">
            Abrir editor com operação destacada
          </button>
        </div>
      )}
      {pieces.length === 0 ? (
        <p className="panel p-4 text-sm text-muted-foreground">
          Nenhuma peça carregada. Importe CSV/JSON ou carregue o projeto de demonstração no dashboard.
        </p>
      ) : (
        <div className="panel pecas-list flex flex-col overflow-auto">
          <table className="w-full border-collapse text-xs">
            <thead className="sticky top-0 z-10">
              <tr className="bg-secondary">
                {["", "Ordem", "Código", "Nome", "Compr. X", "Larg. Y", "Qtd", "Material", "Esp.", "Veio", "Grupo", "Fita", "Ops", "Status"].map(
                  (h, i) => (
                    <th key={i} className="tech-label border-b border-border p-2 text-left">
                      {h}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody className="num">
              {filtered.slice(0, 400).map((p) => {
                const issues = validation.issues.filter((i) => i.pieceId === p.id);
                const worst = issues.find((i) => i.severity === "CRITICAL")
                  ? "CRITICAL"
                  : issues.find((i) => i.severity === "ERROR")
                    ? "ERROR"
                    : issues.length
                      ? "WARNING"
                      : "VALID";
                return (
                  <tr key={p.id} className={p.id===requestedPieceId
                    ?"bg-warning/10 outline outline-1 outline-warning/50"
                    :"odd:bg-card row-hl"}>
                    <td className="border-b border-border p-2">
                      <button
                        onClick={() => openEditor(p.id,p.id===requestedPieceId?requestedOperationId:undefined)}
                        title="Abrir editor da peça em nova janela"
                        className="rounded border border-accent bg-accent/10 px-2 py-0.5 text-[11px] font-medium text-accent hover:bg-accent/20"
                      >
                        Editar ↗
                      </button>
                    </td>
                    <td className="border-b border-border p-2">
                      <input type="checkbox" aria-label={`Selecionar peça ${p.code} para grupo de veio`}
                        checked={selectedGrainIds.includes(p.id)}
                        disabled={!!p.grainGroup}
                        title={p.grainGroup ? "Desagrupe primeiro para selecionar" : "Selecionar na ordem de continuidade do veio"}
                        onChange={(e) => toggleGrainSelection(p.id, e.target.checked)}
                      />
                    </td>
                    <td className="border-b border-border p-2 font-medium">{p.code}</td>
                    <td className="border-b border-border p-2">{p.name}</td>
                    <td className="border-b border-border p-2">{fmt(p.width)}</td>
                    <td className="border-b border-border p-2">{fmt(p.height)}</td>
                    <td className="border-b border-border p-2">{p.quantity}</td>
                    <td className="border-b border-border p-2">{p.material}</td>
                    <td className="border-b border-border p-2">{fmt(p.thickness)}</td>
                    <td className="border-b border-border p-2">{p.grainDirection}</td>
                    <td className="border-b border-border p-2 font-semibold">
                      {grainLabels.get(p.id) ?? "—"}
                    </td>
                    <td className="border-b border-border p-2">
                      <TapeCell piece={p} />
                    </td>
                    <td className="border-b border-border p-2">{p.operations.length}</td>
                    <td className="border-b border-border p-2">
                      <StatusTag status={worst} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {filtered.length > 400 && (
            <p className="p-2 text-xs text-muted-foreground">
              Exibindo 400 de {filtered.length} peças (use o filtro para refinar).
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function AddPieceForm({
  existingCodes,
  defaultThickness,
  defaultMaterial,
  onAdd,
  onCancel,
}: {
  existingCodes: string[];
  defaultThickness: number | null;
  defaultMaterial: string;
  onAdd: (piece: Piece) => void;
  onCancel: () => void;
}) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [width, setWidth] = useState<number | null>(null);
  const [height, setHeight] = useState<number | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [thickness, setThickness] = useState<number | null>(defaultThickness);
  const [material, setMaterial] = useState(defaultMaterial);
  const [grain, setGrain] = useState<GrainDirection>("none");
  const [fita, setFita] = useState({ top: false, bottom: false, left: false, right: false });
  const [rotationLocked, setRotationLocked] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    const c = code.trim();
    if (!c) return setError("Informe o código da peça.");
    if (existingCodes.includes(c.toUpperCase())) return setError(`O código "${c}" já existe.`);
    if (!width || width <= 0) return setError("Informe o comprimento X (mm).");
    if (!height || height <= 0) return setError("Informe a largura Y (mm).");
    if (!Number.isInteger(quantity) || quantity < 1) return setError("Quantidade deve ser um inteiro ≥ 1.");
    const piece: Piece = {
      id: `manual_${Date.now()}_${c}`,
      code: c,
      name: name.trim() || c,
      material: material.trim() || "NÃO INFORMADO",
      thickness,
      width,
      height,
      quantity,
      grainDirection: grain,
      rotationLocked,
      edgeBanding: fita,
      face: "unknown",
      operations: [],
      origin: { file: "entrada manual", line: null, jsonPath: null },
    };
    onAdd(piece);
  };

  return (
    <section className="panel mb-4 p-4">
      <h2 className="tech-label mb-3">Nova peça — entrada manual</h2>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <Inp label="Código *" value={code} onChange={setCode} />
        <Inp label="Nome" value={name} onChange={setName} />
        <Num label="Comprimento X (mm) *" value={width} onChange={setWidth} />
        <Num label="Largura Y (mm) *" value={height} onChange={setHeight} />
        <Num label="Quantidade" value={quantity} onChange={(v) => setQuantity(v ?? 1)} />
        <Num label="Espessura (mm)" value={thickness} onChange={setThickness} />
        <Inp label="Material" value={material} onChange={setMaterial} />
        <label className="block">
          <span className="tech-label">Veio</span>
          <select
            value={grain}
            onChange={(e) => setGrain(e.target.value as GrainDirection)}
            className="mt-1 w-full rounded border border-input bg-card px-2 py-1 text-sm"
          >
            {["none", "horizontal", "vertical", "unknown"].map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="mt-3 flex flex-wrap gap-3 text-xs">
        {(["top", "bottom", "left", "right"] as const).map((s) => (
          <label key={s} className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={fita[s]}
              onChange={(e) => setFita((f) => ({ ...f, [s]: e.target.checked }))}
            />
            fita {s}
          </label>
        ))}
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={rotationLocked} onChange={(e) => setRotationLocked(e.target.checked)} />
          rotação bloqueada
        </label>
      </div>
      {error && <p className="mt-2 text-xs text-error">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button
          onClick={submit}
          className="rounded border border-accent bg-accent/10 px-4 py-1.5 text-xs font-medium text-accent hover:bg-accent/20"
        >
          Adicionar
        </button>
        <button
          onClick={onCancel}
          className="rounded border border-border bg-card px-4 py-1.5 text-xs hover:bg-secondary"
        >
          Cancelar
        </button>
      </div>
    </section>
  );
}

