import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { PROMOB_PREVIEW_LAYERS, type PreviewFeatureKind, type PromobPreviewFeature } from "@/lib/cnc/promob-preview-features";

export function usePromobPreview(features: PromobPreviewFeature[], activeModule: string, explode: number) {
  const [layers, setLayers] = useState<Set<PreviewFeatureKind>>(() => new Set(PROMOB_PREVIEW_LAYERS.map(({ key }) => key)));
  const [focus, setFocus] = useState<{ key: number; feature: PromobPreviewFeature } | null>(null);
  const moduleFeatures = useMemo(() => features.filter((feature) =>
    !activeModule || (feature.moduleId || "Sem módulo") === activeModule), [features, activeModule]);
  const visibleFeatures = useMemo(() => explode > 0 ? [] : moduleFeatures.filter((feature) => layers.has(feature.kind)),
    [moduleFeatures, layers, explode]);

  function toggle(kind: PreviewFeatureKind) {
    setLayers((previous) => {
      const next = new Set(previous);
      if (next.has(kind)) next.delete(kind); else next.add(kind);
      return next;
    });
  }

  return {
    layers, focus, moduleFeatures, visibleFeatures, toggle,
    focusFeature: (feature: PromobPreviewFeature) => setFocus((previous) => ({ key: (previous?.key ?? 0) + 1, feature })),
    clearFocus: () => setFocus(null),
  };
}

export function PromobPreviewControls({ preview, paused, onFocus, initiallyOpen = false }: {
  preview: ReturnType<typeof usePromobPreview>;
  paused: boolean;
  onFocus: (feature: PromobPreviewFeature) => void;
  initiallyOpen?: boolean;
}) {
  return (
    <details className="space-y-2 rounded-md border border-border p-2" open={initiallyOpen}>
      <summary className="cursor-pointer text-xs font-semibold uppercase">Furos, usinagens e dobradiças</summary>
      <div className="flex flex-wrap gap-1">
        {PROMOB_PREVIEW_LAYERS.map(({ key, label, color }) => {
          const count = preview.moduleFeatures.filter((feature) => feature.kind === key).length;
          const enabled = preview.layers.has(key);
          return <Button key={key} size="sm" variant={enabled ? "secondary" : "outline"} aria-pressed={enabled}
            disabled={!count} onClick={() => preview.toggle(key)}>
            <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: `rgb(${color.map((v) => Math.round(v * 255)).join(" ")})` }} />
            {label} ({count})
          </Button>;
        })}
      </div>
      {paused ? (
        <p className="text-xs text-muted-foreground">Volte à vista montada para conferir os detalhes nas posições do arquivo.</p>
      ) : preview.visibleFeatures.length > 0 && (
        <>
          <p className="text-xs text-muted-foreground">Selecione um registro para aproximar no Raio X.</p>
          <div className="max-h-44 space-y-1 overflow-y-auto">
            {preview.visibleFeatures.map((feature) => (
              <button type="button" key={feature.id} className="block w-full rounded px-1 py-1 text-left hover:bg-muted"
                onClick={() => onFocus(feature)}>
                <span className="block text-xs font-medium">{feature.label}</span>
                {feature.code && <span className="text-xs text-muted-foreground">
                  Código {feature.code}{feature.depth ? ` · profundidade declarada ${feature.depth} mm` : ""}
                </span>}
              </button>
            ))}
          </div>
        </>
      )}
    </details>
  );
}
