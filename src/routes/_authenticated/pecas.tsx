import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/cnc/AppShell";
import { fmt } from "@/lib/cnc/geometry";
import { useCnc } from "@/lib/cnc/store";
import { generatePieceDxf } from "@/lib/cnc/dxf";
import { downloadBlob } from "@/lib/cnc/exporters";
import type { CNCOperation, Face, GrainDirection, OperationType, Piece } from "@/lib/cnc/types";
import { buildTapeRegistry, distinctTapes, pieceTapes, EDGE_LABEL, DEFAULT_TAPE_COLOR } from "@/lib/cnc/tapes";

export const Route = createFileRoute("/_authenticated/pecas")({
  head: () => ({
    meta: [
      { title: "Peças e edição manual — CNC NEST PRO" },
      {
        name: "description",
        content:
          "Modelo interno de peças: dimensões, material, espessura, veio, fita de borda, rotação e operações CNC com edição manual e rastreabilidade.",
      },
      { property: "og:title", content: "Peças e edição manual — CNC NEST PRO" },
      { property: "og:description", content: "Revise e edite peças e operações antes de gerar o nesting." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PecasPage,
});

function PecasPage() {
  const {
    pieces,
    addPiece,
    updatePiece,
    updateOperation,
    addOperation,
    removeOperation,
    removePiece,
    validation,
  } = useCnc();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [adding, setAdding] = useState(false);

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
  const selected = pieces.find((p) => p.id === selectedId) ?? null;

  return (
    <div>
      <PageHeader
        title="Peças"
        actions={
          <div className="flex items-center gap-2">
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
            setSelectedId(piece.id);
            toast.success(`Peça ${piece.code} adicionada. Reprocesse o nesting.`);
          }}
        />
      )}

      {pieces.length === 0 ? (
        <p className="panel p-4 text-sm text-muted-foreground">
          Nenhuma peça carregada. Importe CSV/JSON ou carregue o projeto de demonstração no dashboard.
        </p>
      ) : (
        <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
          <div className="panel flex max-h-[calc(100vh-260px)] flex-col overflow-auto">
            <table className="w-full border-collapse text-xs">
              <thead className="sticky top-0 z-10">
                <tr className="bg-secondary">
                  {["Código", "Nome", "Compr. X", "Larg. Y", "Qtd", "Material", "Esp.", "Veio", "Fita", "Ops", "Status"].map(
                    (h) => (
                      <th key={h} className="tech-label border-b border-border p-2 text-left">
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
                    <tr
                      key={p.id}
                      onClick={() => setSelectedId(p.id)}
                      className={`cursor-pointer odd:bg-card hover:bg-secondary ${
                        selectedId === p.id ? "bg-accent/15" : ""
                      }`}
                    >
                      <td className="border-b border-border p-2 font-medium">{p.code}</td>
                      <td className="border-b border-border p-2">{p.name}</td>
                      <td className="border-b border-border p-2">{fmt(p.width)}</td>
                      <td className="border-b border-border p-2">{fmt(p.height)}</td>
                      <td className="border-b border-border p-2">{p.quantity}</td>
                      <td className="border-b border-border p-2">{p.material}</td>
                      <td className="border-b border-border p-2">{fmt(p.thickness)}</td>
                      <td className="border-b border-border p-2">{p.grainDirection}</td>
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

          <div className="space-y-4">
            {selected ? (
              <>
                <PieceViewer piece={selected} />
                <BandingRotationPanel
                  piece={selected}
                  onChange={(patch) => updatePiece(selected.id, patch)}
                />
                <HingePanel
                  piece={selected}
                  onUpdate={(opId, patch) => updateOperation(selected.id, opId, patch)}
                />
                <OperationsPanel
                  piece={selected}
                  onUpdate={(opId, patch) => updateOperation(selected.id, opId, patch)}
                  onAdd={(op) => addOperation(selected.id, op)}
                  onRemove={(opId) => removeOperation(selected.id, opId)}
                />
                <Inspector piece={selected} onChange={(patch) => updatePiece(selected.id, patch)} onRemove={() => {
                  removePiece(selected.id);
                  setSelectedId(null);
                  toast.success("Peça removida. Reprocesse o nesting.");
                }} />
                <section className="panel p-4">
                  <h2 className="tech-label mb-2">Rastreabilidade — ver origem</h2>
                  <button
                    onClick={() => downloadBlob(generatePieceDxf(selected), `PECA_${selected.code}.dxf`, "application/dxf")}
                    className="mt-3 w-full rounded border border-border bg-card px-3 py-1.5 text-xs hover:bg-secondary"
                  >
                    Exportar DXF da peça
                  </button>
                </section>
              </>
            ) : (
              <p className="panel p-4 text-sm text-muted-foreground">Selecione uma peça na tabela para editar.</p>
            )}
          </div>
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

const GROOVE_TYPES: OperationType[] = ["SLOT", "CHANNEL", "RECESS", "POCKET"];
const HOLE_TYPES: OperationType[] = ["HOLE", "THROUGH_HOLE", "BLIND_HOLE", "DRILLING", "HINGE", "MINIFIX", "DOWEL"];
const isGroove = (t: string) => (GROOVE_TYPES as string[]).includes(t);
const isHole = (t: string) => (HOLE_TYPES as string[]).includes(t);

