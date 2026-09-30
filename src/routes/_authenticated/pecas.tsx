import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/cnc/AppShell";
import { fmt } from "@/lib/cnc/geometry";
import { useCnc } from "@/lib/cnc/store";
import { traceInstance } from "@/lib/cnc/audit";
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
    nesting,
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
        description="Cada peça é um elemento real de fabricação, com rastreabilidade até a linha do arquivo original."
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
                  {(() => {
                    const t = traceInstance(selected, nesting, nesting?.sheets.flatMap((s) => s.items).find((i) => i.pieceId === selected.id)?.instanceId ?? null);
                    return (
                      <dl className="num space-y-1 text-xs">
                        <Line k="Arquivo" v={t.file} />
                        <Line k="Linha CSV" v={t.line !== null ? String(t.line) : "—"} />
                        <Line k="Caminho JSON" v={t.jsonPath ?? "—"} />
                        <Line k="Operações" v={String(t.operations)} />
                        <Line k="Chapa" v={t.sheet ?? "não posicionada"} />
                        <Line k="Posição" v={t.x !== null ? `X ${fmt(t.x)} / Y ${fmt(t.y)}` : "—"} />
                        <Line k="Rotação" v={t.rotation !== null ? `${t.rotation}°` : "—"} />
                      </dl>
                    );
                  })()}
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

function Toggle({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`rounded-full border px-2.5 py-1 text-[10px] font-medium transition-colors ${
        on ? "border-accent bg-accent/15 text-accent" : "border-border bg-card text-muted-foreground hover:bg-secondary"
      }`}
    >
      {children}
    </button>
  );
}

function PieceViewer({ piece, highlightId }: { piece: Piece; highlightId?: string | null }) {
  const [showBanding, setShowBanding] = useState(true);
  const [showHoles, setShowHoles] = useState(true);
  const [showGrooves, setShowGrooves] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const w = piece.width;
  const h = piece.height;
  if (!w || !h || w <= 0 || h <= 0) {
    return (
      <section className="panel p-4">
        <h2 className="tech-label mb-2">Visualização — {piece.code}</h2>
        <p className="text-xs text-muted-foreground">Dimensões não informadas — impossível renderizar a peça.</p>
      </section>
    );
  }

  // canvas interno: largura fixa 1000 unidades, altura proporcional + moldura de cotas
  const cw = 1000;
  const ch = Math.max(80, Math.round((h / w) * cw));
  const pad = 56;
  const u = cw / w; // unidades por mm
  const sy = (y: number) => ch - y * u; // origem inferior-esquerda -> SVG
  const edges = piece.edgeBanding;
  const tapes = pieceTapes(piece);
  const tapeReg = buildTapeRegistry([piece]);
  const tapeColor = (k: "top" | "bottom" | "left" | "right") =>
    distinctTapes(piece).length > 1 ? tapeReg.color(tapes[k]) : DEFAULT_TAPE_COLOR;
  const bandStroke = Math.max(3, 1.2 * u);
  const bandInset = bandStroke / 2;
  const gridStep = w > 1200 ? 100 : w > 400 ? 50 : 10;
  const gridLinesX = Array.from({ length: Math.floor(w / gridStep) }, (_, i) => (i + 1) * gridStep);
  const gridLinesY = Array.from({ length: Math.floor(h / gridStep) }, (_, i) => (i + 1) * gridStep);

  const holes = piece.operations.filter((o) => isHole(o.type));
  const grooves = piece.operations.filter((o) => isGroove(o.type));

  return (
    <section className="technical-viewer">
      <div className="technical-viewer__bar px-4">
        <div>
          <h2 className="tech-label">Visualização</h2>
          <p className="num text-xs font-medium">
            {piece.code} · {fmt(w)} × {fmt(h)} mm
            {piece.thickness ? ` × ${fmt(piece.thickness)}` : ""}
          </p>
        </div>
        <div className="num flex flex-col items-end gap-0.5 text-[10px] text-muted-foreground">
          <span>{holes.length} furos</span>
          <span>{grooves.length} rasgos</span>
        </div>
      </div>

      <div className="technical-viewer__canvas p-4">
        <div className="piece-viewer__frame rounded border border-border bg-card p-3 shadow-inner">
          <svg
            viewBox={`${-pad} ${-pad} ${cw + pad * 2} ${ch + pad * 2}`}
            preserveAspectRatio="xMidYMid meet"
            className="block h-full w-full text-foreground"
            role="img"
            aria-label={`Croqui da peça ${piece.code}`}
          >
            {/* corpo da peça */}
            <rect x={0} y={0} width={cw} height={ch} fill="var(--color-secondary)" opacity={0.65} />
            {showGrid && (
              <g stroke="currentColor" strokeWidth={0.8} opacity={0.18}>
                {gridLinesX.map((v) => (
                  <line key={`gx${v}`} x1={v * u} y1={0} x2={v * u} y2={ch} />
                ))}
                {gridLinesY.map((v) => (
                  <line key={`gy${v}`} x1={0} y1={sy(v)} x2={cw} y2={sy(v)} />
                ))}
              </g>
            )}
            {/* contorno */}
            <rect x={0} y={0} width={cw} height={ch} fill="none" stroke="currentColor" strokeWidth={3} />

            {/* cotas */}
            <g stroke="currentColor" strokeWidth={1.2} opacity={0.65}>
              <line x1={0} y1={ch + 26} x2={cw} y2={ch + 26} />
              <line x1={0} y1={ch + 18} x2={0} y2={ch + 34} />
              <line x1={cw} y1={ch + 18} x2={cw} y2={ch + 34} />
              <line x1={-26} y1={0} x2={-26} y2={ch} />
              <line x1={-34} y1={0} x2={-18} y2={0} />
              <line x1={-34} y1={ch} x2={-18} y2={ch} />
            </g>
            <text
              x={cw / 2}
              y={ch + 52}
              textAnchor="middle"
              fill="currentColor"
              fontSize={26}
              opacity={0.75}
            >
              {fmt(w)} mm
            </text>
            <text
              x={-36}
              y={ch / 2}
              textAnchor="middle"
              fill="currentColor"
              fontSize={26}
              opacity={0.75}
              transform={`rotate(-90 -36 ${ch / 2})`}
            >
              {fmt(h)} mm
            </text>

            {/* fita de borda */}
            {showBanding && (
              <g
                strokeWidth={bandStroke}
                strokeDasharray={`${Math.min(6 * u, 24)} ${Math.min(4 * u, 16)}`}
                fill="none"
              >
                {edges.top && <line stroke={tapeColor("top")} x1={0} y1={bandInset} x2={cw} y2={bandInset} />}
                {edges.bottom && (
                  <line stroke={tapeColor("bottom")} x1={0} y1={ch - bandInset} x2={cw} y2={ch - bandInset} />
                )}
                {edges.left && <line stroke={tapeColor("left")} x1={bandInset} y1={0} x2={bandInset} y2={ch} />}
                {edges.right && (
                  <line stroke={tapeColor("right")} x1={cw - bandInset} y1={0} x2={cw - bandInset} y2={ch} />
                )}
              </g>
            )}

            {/* operações */}
            {piece.operations.map((op) => {
              if (op.x === null || op.y === null) return null;
              const hot = highlightId === op.id;
              if (isHole(op.type)) {
                if (!showHoles) return null;
                const d = op.diameter ?? 5;
                const r = Math.max((d / 2) * u, 3);
                return (
                  <g key={op.id}>
                    <circle
                      cx={op.x * u}
                      cy={sy(op.y)}
                      r={r}
                      fill={hot ? "color-mix(in oklab, var(--color-op-hole) 20%, transparent)" : "none"}
                      stroke="var(--color-op-hole)"
                      strokeWidth={hot ? 4 : 2}
                    >
                      <title>{`${op.type} Ø${fmt(op.diameter)} @ X${fmt(op.x)} Y${fmt(op.y)}`}</title>
                    </circle>
                    {hot && <circle cx={op.x * u} cy={sy(op.y)} r={r + 8} fill="none" stroke="var(--color-op-hole)" strokeWidth={1.5} strokeDasharray="6 6" />}
                  </g>
                );
              }
              if (isGroove(op.type)) {
                if (!showGrooves) return null;
                const gw = (op.width ?? 0) * u;
                const gh = (op.height ?? 0) * u;
                if (gw <= 0 && gh <= 0) return null;
                const horizontal = gw >= gh;
                const sw = Math.max(horizontal ? gh : gw, 2.5);
                const x1 = op.x * u;
                const y1 = sy(op.y + (op.height ?? 0));
                const common = {
                  stroke: hot ? "var(--color-info)" : "var(--color-op-slot)",
                  strokeWidth: sw,
                  strokeLinecap: "round" as const,
                };
                return horizontal ? (
                  <line key={op.id} x1={x1} y1={y1 + gh / 2} x2={x1 + gw} y2={y1 + gh / 2} {...common}>
                    <title>{`${op.type} ${fmt(op.width)}×${fmt(op.height)} @ X${fmt(op.x)} Y${fmt(op.y)}`}</title>
                  </line>
                ) : (
                  <line key={op.id} x1={x1 + gw / 2} y1={y1} x2={x1 + gw / 2} y2={y1 + gh} {...common}>
                    <title>{`${op.type} ${fmt(op.width)}×${fmt(op.height)} @ X${fmt(op.x)} Y${fmt(op.y)}`}</title>
                  </line>
                );
              }
              return null;
            })}
          </svg>
        </div>
        <div className="technical-viewer__legend -mx-4 -mb-4 mt-3">
          <span className="technical-viewer__legend-item text-op-hole">
            <span className="inline-block size-2.5 rounded-full border-2 border-current" /> furo
          </span>
          <span className="technical-viewer__legend-item text-op-slot">
            <span className="technical-viewer__swatch" /> rasgo (espessura real)
          </span>
          <span className="technical-viewer__legend-item text-op-hole">
            <span className="inline-block w-4 border-t-2 border-dashed border-current" /> fita de borda
          </span>
        </div>
      </div>
    </section>
  );
}

function BandingRotationPanel({
  piece,
  onChange,
}: {
  piece: Piece;
  onChange: (patch: Partial<Piece>) => void;
}) {
  return (
    <section className="panel p-4">
      <h2 className="tech-label mb-3">Fitas de borda e rotação</h2>
      <div className="flex flex-wrap items-center gap-4 text-xs">
        <div className="flex flex-wrap gap-3">
          {(["top", "bottom", "left", "right"] as const).map((s) => {
            const tapes = pieceTapes(piece);
            const reg = buildTapeRegistry([piece]);
            const color = distinctTapes(piece).length > 1 ? reg.color(tapes[s]) : DEFAULT_TAPE_COLOR;
            return (
              <label key={s} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={piece.edgeBanding[s]}
                  onChange={(e) =>
                    onChange({ edgeBanding: { ...piece.edgeBanding, [s]: e.target.checked } })
                  }
                />
                <span
                  className="inline-block h-2.5 w-2.5 rounded-sm"
                  style={{ background: piece.edgeBanding[s] ? color : "transparent", border: `1px solid ${color}` }}
                />
                {EDGE_LABEL[s]}
                <input
                  type="text"
                  placeholder="cor / fita"
                  className="input h-6 w-28 px-1 text-[11px]"
                  disabled={!piece.edgeBanding[s]}
                  value={piece.edgeTapes?.[s] ?? ""}
                  onChange={(e) =>
                    onChange({
                      edgeTapes: {
                        top: piece.edgeTapes?.top ?? null,
                        bottom: piece.edgeTapes?.bottom ?? null,
                        left: piece.edgeTapes?.left ?? null,
                        right: piece.edgeTapes?.right ?? null,
                        [s]: e.target.value.trim() || null,
                      },
                    })
                  }
                />
              </label>
            );
          })}
        </div>
        <div className="h-4 w-px bg-border" />
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={piece.rotationLocked}
            onChange={(e) => onChange({ rotationLocked: e.target.checked })}
          />
          rotação bloqueada
        </label>
      </div>
    </section>
  );
}

function HingePanel({
  piece,
  onUpdate,
}: {
  piece: Piece;
  onUpdate: (opId: string, patch: Partial<CNCOperation>) => void;
}) {
  const hinges = piece.operations.filter((o) => o.type === "HINGE");
  if (hinges.length === 0) return null;

  // Dobradiças ficam sempre sobre a MAIOR dimensão da peça: eixo do furo a
  // "offset" de cada extremidade do lado maior e a "edge" da aresta do lado menor.
  const w = piece.width ?? 0;
  const h = piece.height ?? 0;
  const alongX = w > h; // porta deitada: furos na horizontal; em pé: na vertical
  const axis = alongX ? ("x" as const) : ("y" as const);
  const cross = alongX ? ("y" as const) : ("x" as const);
  const maior = alongX ? w : h;
  const sorted = [...hinges].sort((a, b) => (a[axis] ?? 0) - (b[axis] ?? 0));
  const first = sorted[0]!;
  const offset = first[axis] ?? 117.5;
  const edge = first[cross] ?? 22.5;
  const dia = first.diameter ?? 35;
  const dep = first.depth ?? 13;

  const apply = (patch: { offset?: number; edge?: number; diameter?: number; depth?: number }) => {
    const n = sorted.length;
    sorted.forEach((op, i) => {
      const p: Partial<CNCOperation> = {};
      if (patch.offset !== undefined) {
        // extremos no offset; intermediários igualmente distribuídos
        const t = n === 1 ? 0.5 : i / (n - 1);
        p[axis] = Math.round((patch.offset + (maior - 2 * patch.offset) * t) * 10) / 10;
      }
      if (patch.edge !== undefined) p[cross] = patch.edge;
      if (patch.diameter !== undefined) p.diameter = patch.diameter;
      if (patch.depth !== undefined) p.depth = patch.depth;
      onUpdate(op.id, p);
    });
    toast.success("Furos de dobradiça ajustados.");
  };

  return (
    <section className="panel border-accent/40 p-4">
      <h2 className="tech-label mb-1">Furos de dobradiça — Porta ({hinges.length})</h2>
      <p className="mb-3 text-[11px] text-muted-foreground">
        Quantidade por tamanho (≤900 = 2 · 910–1500 = 3 · 1510–2000 = 4 · 2010–2700 = 5 furos), sobre a
        maior dimensão ({alongX ? `comprimento X = ${fmt(w)} mm` : `altura Y = ${fmt(h)} mm`}): extremos na
        distância das extremidades e intermediários igualmente distribuídos.
      </p>
      <div className="grid grid-cols-2 gap-2">
        <Num label={`Distância das extremidades ${alongX ? "X" : "Y"} (mm)`} value={offset} onChange={(v) => v !== null && apply({ offset: v })} />
        <Num label={`Distância da aresta ${alongX ? "Y" : "X"} (mm)`} value={edge} onChange={(v) => v !== null && apply({ edge: v })} />
        <Num label="Diâmetro (mm)" value={dia} onChange={(v) => v !== null && apply({ diameter: v })} />
        <Num label="Profundidade (mm)" value={dep} onChange={(v) => v !== null && apply({ depth: v })} />
      </div>
      <p className="num mt-2 text-[11px] text-muted-foreground">
        Furos atuais: {sorted.map((o) => `${alongX ? "X" : "Y"} ${fmt(o[axis])}`).join(" · ")}
      </p>
    </section>
  );
}

function OperationsPanel({
  piece,
  onUpdate,
  onAdd,
  onRemove,
}: {
  piece: Piece;
  onUpdate: (opId: string, patch: Partial<CNCOperation>) => void;
  onAdd: (op: CNCOperation) => void;
  onRemove: (opId: string) => void;
}) {
  const [mode, setMode] = useState<"none" | "hole" | "groove">("none");
  const [x, setX] = useState<number | null>(null);
  const [y, setY] = useState<number | null>(null);
  const [diameter, setDiameter] = useState<number | null>(8);
  const [depth, setDepth] = useState<number | null>(null);
  const [gw, setGw] = useState<number | null>(null);
  const [gh, setGh] = useState<number | null>(4);
  const [face, setFace] = useState<Face>("TOP");
  const [type, setType] = useState<OperationType>("HOLE");
  const [error, setError] = useState<string | null>(null);

  const open = (m: "hole" | "groove") => {
    setMode((cur) => (cur === m ? "none" : m));
    setError(null);
    setType(m === "hole" ? "HOLE" : "SLOT");
  };

  const submit = () => {
    if (x === null || y === null) return setError("Informe X e Y (mm, origem inferior-esquerda).");
    if (mode === "hole" && (!diameter || diameter <= 0)) return setError("Informe o diâmetro do furo.");
    if (mode === "groove" && ((!gw || gw <= 0) || (!gh || gh <= 0)))
      return setError("Informe comprimento e largura do rasgo.");
    const op: CNCOperation = {
      id: `manual_op_${Date.now()}`,
      pieceId: piece.id,
      type,
      x,
      y,
      width: mode === "groove" ? gw : null,
      height: mode === "groove" ? gh : null,
      diameter: mode === "hole" ? diameter : null,
      depth,
      angle: null,
      face,
      tool: null,
      metadata: { origem: "entrada manual" },
    };
    onAdd(op);
    setMode("none");
    setError(null);
    toast.success(mode === "hole" ? "Furo adicionado." : "Rasgo adicionado.");
  };

  return (
    <section className="panel p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="tech-label">Operações ({piece.operations.length})</h2>
        <div className="flex gap-1.5">
          <button
            onClick={() => open("hole")}
            className="rounded border border-accent bg-accent/10 px-2 py-1 text-[10px] font-medium text-accent hover:bg-accent/20"
          >
            + Furo
          </button>
          <button
            onClick={() => open("groove")}
            className="rounded border border-accent bg-accent/10 px-2 py-1 text-[10px] font-medium text-accent hover:bg-accent/20"
          >
            + Rasgo
          </button>
        </div>
      </div>

      {mode !== "none" && (
        <div className="mb-3 rounded border border-accent/40 bg-accent/5 p-3">
          <p className="tech-label mb-2">{mode === "hole" ? "Novo furo" : "Novo rasgo"}</p>
          <div className="grid grid-cols-2 gap-2">
            <Num label="X (mm)" value={x} onChange={setX} />
            <Num label="Y (mm)" value={y} onChange={setY} />
            {mode === "hole" ? (
              <>
                <Num label="Diâmetro (mm)" value={diameter} onChange={setDiameter} />
                <Num label="Profundidade (mm)" value={depth} onChange={setDepth} />
              </>
            ) : (
              <>
                <Num label="Comprimento X (mm)" value={gw} onChange={setGw} />
                <Num label="Largura Y (mm)" value={gh} onChange={setGh} />
                <Num label="Profundidade (mm)" value={depth} onChange={setDepth} />
              </>
            )}
            <label className="block">
              <span className="tech-label">Tipo</span>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as OperationType)}
                className="mt-1 w-full rounded border border-input bg-card px-2 py-1 text-sm"
              >
                {(mode === "hole" ? HOLE_TYPES : GROOVE_TYPES).map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="tech-label">Face</span>
              <select
                value={face}
                onChange={(e) => setFace(e.target.value as Face)}
                className="mt-1 w-full rounded border border-input bg-card px-2 py-1 text-sm"
              >
                {["TOP", "BOTTOM", "unknown"].map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {error && <p className="mt-2 text-xs text-error">{error}</p>}
          <div className="mt-3 flex gap-2">
            <button
              onClick={submit}
              className="rounded border border-accent bg-accent/15 px-3 py-1.5 text-xs font-medium text-accent hover:bg-accent/25"
            >
              Adicionar
            </button>
            <button
              onClick={() => setMode("none")}
              className="rounded border border-border bg-card px-3 py-1.5 text-xs hover:bg-secondary"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      <div className="max-h-96 space-y-2 overflow-y-auto">
        {piece.operations.map((op) => (
          <div key={op.id} className="rounded border border-border bg-card p-2">
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="num text-xs font-medium">
                {isHole(op.type) ? "⌀ " : "▬ "}
                {op.type}
              </span>
              <div className="flex items-center gap-2">
                <span className="tech-label">{op.face}</span>
                <button
                  onClick={() => {
                    onRemove(op.id);
                    toast.success("Operação removida.");
                  }}
                  className="rounded border border-destructive/50 px-1.5 py-0.5 text-[10px] text-destructive hover:bg-destructive/10"
                >
                  excluir
                </button>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(["x", "y", "width", "height", "diameter", "depth"] as const).map((f) => (
                <label key={f} className="block">
                  <span className="tech-label">{f}</span>
                  <input
                    type="number"
                    step="0.01"
                    value={op[f] ?? ""}
                    onChange={(e) =>
                      onUpdate(op.id, { [f]: e.target.value === "" ? null : Number(e.target.value) })
                    }
                    className="num w-full rounded border border-input bg-background px-1 py-0.5 text-xs"
                  />
                </label>
              ))}
            </div>
          </div>
        ))}
        {piece.operations.length === 0 && (
          <p className="text-xs text-muted-foreground">
            Nenhuma operação associada — use “+ Furo” ou “+ Rasgo” para adicionar manualmente.
          </p>
        )}
      </div>
    </section>
  );
}

function Line({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="truncate">{v}</dd>
    </div>
  );
}

export function StatusTag({ status }: { status: string }) {
  const map: Record<string, string> = {
    CRITICAL: "border-critical/40 bg-critical/10 text-critical",
    ERROR: "border-error/40 bg-error/10 text-error",
    WARNING: "border-warning/40 bg-warning/10 text-warning",
    VALID: "border-success/40 bg-success/10 text-success",
    INFO: "border-info/40 bg-info/10 text-info",
  };
  return <span className={`rounded border px-1.5 py-0.5 text-[10px] ${map[status] ?? map["INFO"]}`}>{status}</span>;
}

function Inspector({
  piece,
  onChange,
  onRemove,
}: {
  piece: Piece;
  onChange: (patch: Partial<Piece>) => void;
  onRemove: () => void;
}) {
  return (
    <section className="panel p-4">
      <h2 className="tech-label mb-3">Edição — {piece.code}</h2>
      <div className="grid grid-cols-2 gap-2">
        <Inp label="Código" value={piece.code} onChange={(v) => onChange({ code: v })} />
        <Inp label="Nome" value={piece.name} onChange={(v) => onChange({ name: v })} />
        <Num label="Comprimento X" value={piece.width} onChange={(v) => onChange({ width: v })} />
        <Num label="Largura Y" value={piece.height} onChange={(v) => onChange({ height: v })} />
        <Num label="Espessura" value={piece.thickness} onChange={(v) => onChange({ thickness: v })} />
        <Num label="Quantidade" value={piece.quantity} onChange={(v) => onChange({ quantity: v ?? 1 })} />
        <Inp label="Material" value={piece.material} onChange={(v) => onChange({ material: v })} />
        <label className="block">
          <span className="tech-label">Veio</span>
          <select
            value={piece.grainDirection}
            onChange={(e) => onChange({ grainDirection: e.target.value as GrainDirection })}
            className="mt-1 w-full rounded border border-input bg-card px-2 py-1 text-sm"
          >
            {["horizontal", "vertical", "none", "unknown"].map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </label>
      </div>
      <button
        onClick={onRemove}
        className="mt-3 w-full rounded border border-destructive/50 bg-destructive/10 px-3 py-1.5 text-xs text-destructive hover:bg-destructive/20"
      >
        Excluir peça
      </button>
    </section>
  );
}

function Inp({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block">
      <span className="tech-label">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded border border-input bg-card px-2 py-1 text-sm"
      />
    </label>
  );
}

function Num({ label, value, onChange }: { label: string; value: number | null; onChange: (v: number | null) => void }) {
  return (
    <label className="block">
      <span className="tech-label">{label}</span>
      <input
        type="number"
        step="0.01"
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
        className="num mt-1 w-full rounded border border-input bg-card px-2 py-1 text-sm"
      />
    </label>
  );
}


/** Célula da tabela: arestas com fita, coloridas por fita distinta da peça. */
function TapeCell({ piece }: { piece: Piece }) {
  const tapes = pieceTapes(piece);
  const reg = buildTapeRegistry([piece]);
  const multi = distinctTapes(piece).length > 1;
  const keys = (["top", "bottom", "left", "right"] as const).filter((k) => piece.edgeBanding[k]);
  if (!keys.length) return <span>—</span>;
  return (
    <span className="inline-flex items-center gap-1" title={keys.map((k) => `${EDGE_LABEL[k]}: ${tapes[k] ?? "fita"}`).join(" · ")}>
      {keys.map((k) => (
        <span
          key={k}
          className="font-semibold"
          style={{ color: multi ? reg.color(tapes[k]) : DEFAULT_TAPE_COLOR }}
        >
          {k === "top" ? "T" : k === "bottom" ? "B" : k === "left" ? "L" : "R"}
        </span>
      ))}
      {multi && <span className="text-[10px] text-muted-foreground">({distinctTapes(piece).length} fitas)</span>}
    </span>
  );
}
