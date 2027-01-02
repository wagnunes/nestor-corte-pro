import { useMemo, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Ambiente3DViewer } from "./Ambiente3DViewer";
import type { ExecutiveDimension } from "@/lib/promob/model";
import type { Promob3DScene } from "@/lib/cnc/promob-3d";
import type { PreviewVector } from "@/lib/cnc/promob-preview-features";
import { formatMillimeters } from "@/lib/cnc/technical-detailing";

export function DimensionInspection({ dimension, scene, onClose }: {
  dimension: ExecutiveDimension; scene: Promob3DScene; onClose: () => void;
}) {
  const [selected, setSelected] = useState(-1);
  const witnesses = dimension.evidence!.witnesses;
  const points = useMemo((): [PreviewVector, PreviewVector] => [witnesses[0].point, witnesses[1].point], [witnesses]);
  const hidden = useMemo(() => new Set(scene.parts.flatMap((part, i) =>
    part.kind === "parede" && !witnesses.some(({ id }) => id === part.id) ? [i] : [])), [scene.parts, witnesses]);
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[90vh] w-[calc(100%-2rem)] max-w-4xl overflow-y-auto">
      <DialogHeader>
        <DialogTitle>{dimension.label} mm · {dimension.description}</DialogTitle>
        <DialogDescription>
          {dimension.evidence!.originalId ? `Cota original ${dimension.evidence!.originalId}. ` : ""}
          {dimension.evidence!.axis ? `Medida no eixo de ${dimension.evidence!.axis}. ` : ""}
          {dimension.evidence!.nominalMm !== undefined && `Espessura nominal no código da peça: ${formatMillimeters(dimension.evidence!.nominalMm, false)} mm. `}
          Coordenadas do Promob em milímetros.
        </DialogDescription>
      </DialogHeader>
      <div className="relative h-[min(46vh,440px)] overflow-hidden rounded border border-border bg-background">
        <Ambiente3DViewer parts={scene.parts} selected={selected} hidden={hidden} activeModule="" explode={0}
          xray colorMode="piece" resetKey={0} onSelect={setSelected} dimensionWitnesses={points} />
      </div>
      <ol className="grid gap-2 text-sm md:grid-cols-2">
        {witnesses.map(({ label, point, id, source }, i) => <li key={i} className="rounded border border-border p-2">
          <span aria-hidden className={i ? "text-orange-400" : "text-cyan-400"}>● </span>
          <strong>{i + 1} · {label}</strong>
          <span className="block text-xs text-muted-foreground">{id} · {source === "xml" ? "Limite declarado no XML" : source === "floor" ? "Nível do piso" : source === "wall" ? "Parede importada" : "Ponto da peça"}</span>
          <span className="block break-words text-xs tabular-nums">
            {point.map((value, axis) => `${"XYZ"[axis]} ${formatMillimeters(value, false)}`).join(" · ")}
          </span>
        </li>)}
      </ol>
    </DialogContent>
  </Dialog>;
}
