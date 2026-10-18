import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useCnc } from "@/lib/cnc/store";
import { generatePieceDxf } from "@/lib/cnc/dxf";
import { downloadBlob } from "@/lib/cnc/exporters";
import { fmt } from "@/lib/cnc/geometry";
import {
  BandingRotationPanel,
  HingePanel,
  Inspector,
  OperationsPanel,
  PieceViewer,
} from "@/components/cnc/PieceEditor";

export const Route = createFileRoute("/_authenticated/pecas_/editar/$pieceId")({
  head: () => ({
    meta: [
      { title: "Editor de peça — CNC NEST PRO" },
      { name: "description", content: "Edite dimensões, fitas, rotação, dobradiças e operações CNC de uma peça." },
      { property: "og:title", content: "Editor de peça — CNC NEST PRO" },
      { property: "og:description", content: "Editor de peça em janela separada." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PieceEditorPage,
});

function PieceEditorPage() {
  const { pieceId } = Route.useParams();
  const { pieces, updatePiece, updateOperation, addOperationToMatchingPieces, removeOperation, removePiece, canUndo, undo } = useCnc();
  const piece = pieces.find((p) => p.id === pieceId) ?? null;

  const [waiting, setWaiting] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setWaiting(false), 5500);
    return () => clearTimeout(t);
  }, []);

  if (!piece) {
    if (waiting) {
      return (
        <div className="app-workbench min-h-screen p-6">
          <p className="panel p-4 text-sm text-muted-foreground">Carregando peça…</p>
        </div>
      );
    }
    return (
      <div className="app-workbench min-h-screen p-6">
        <p className="panel p-4 text-sm text-muted-foreground">
          Peça não encontrada. Abra o editor pelo botão Editar (Peças) ou com dois cliques na peça (Nesting), mantendo a janela principal aberta.
        </p>
      </div>
    );
  }

  return (
    <div className="app-workbench min-h-screen bg-background p-4">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="tech-label">Editor de peça</p>
          <h1 className="text-lg font-semibold">
            {piece.code} — {piece.name}
          </h1>
          <p className="text-xs text-muted-foreground num">
            {fmt(piece.width)} × {fmt(piece.height)} mm · {piece.material}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={!canUndo} onClick={undo}
            className="rounded border border-border bg-card px-3 py-1.5 text-xs hover:bg-secondary disabled:opacity-40">
            Desfazer última edição
          </button>
          <button
            onClick={() => downloadBlob(generatePieceDxf(piece), `PECA_${piece.code}.dxf`, "application/dxf")}
            className="rounded border border-border bg-card px-3 py-1.5 text-xs hover:bg-secondary"
          >
            Exportar DXF da peça
          </button>
        </div>
      </header>
      <div className="grid gap-4 lg:grid-cols-[1fr_420px]">
        <div className="space-y-4">
          <PieceViewer piece={piece} emphasis />
          <OperationsPanel
            piece={piece}
            pieces={pieces}
            onUpdate={(opId, patch) => updateOperation(piece.id, opId, patch)}
            onAdd={(op, scope) => addOperationToMatchingPieces(piece.id, op, scope)}
            onRemove={(opId) => removeOperation(piece.id, opId)}
          />
        </div>
        <div className="space-y-4">
          <BandingRotationPanel piece={piece} onChange={(patch) => updatePiece(piece.id, patch)} />
          <HingePanel piece={piece} onUpdate={(opId, patch) => updateOperation(piece.id, opId, patch)} />
          <Inspector
            piece={piece}
            onChange={(patch) => updatePiece(piece.id, patch)}
            onRemove={() => {
              removePiece(piece.id);
              toast.success("Peça removida. Reprocesse o nesting.");
              setTimeout(() => window.close(), 800);
            }}
          />
        </div>
      </div>
    </div>
  );
}
