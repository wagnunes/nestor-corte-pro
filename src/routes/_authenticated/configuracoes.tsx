import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import { PageHeader } from "@/components/cnc/AppShell";
import { NumField } from "@/components/cnc/ProjetoPanel";
import { DEFAULT_COLORS, useCnc, type OperationColors } from "@/lib/cnc/store";
import { DEFAULT_OFFCUT_MIN_AREA, OFFCUT_MIN_SIDE, offcutSizeRequirement } from "@/lib/cnc/offcuts";
import { FelderToolchainPanel } from "@/components/cnc/FelderToolchainPanel";

export const Route = createFileRoute("/_authenticated/configuracoes")({
  head: () => ({
    meta: [
      { title: "Configurações CNC — CNC NEST PRO" },
      {
        name: "description",
        content:
          "Parâmetros CNC avançados: diâmetro padrão, GAP, margem, precisão decimal, rotação permitida, veio obrigatório, dogbone e cores por operação.",
      },
      { property: "og:title", content: "Configurações CNC — CNC NEST PRO" },
      { property: "og:description", content: "Regras de fabricação, precisão e cores do visualizador." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ConfiguracoesPage,
});

function ConfiguracoesPage() {
  const { project, setProject, colors, setColors } = useCnc();
  const s = project.settings;

  const patch = (p: Partial<typeof s>) => setProject({ ...project, settings: { ...s, ...p } });

  return (
    <div className="settings-page">
      <PageHeader
        title="Configurações CNC"
        description="Precisão interna total: coordenadas nunca são arredondadas durante os cálculos, apenas na apresentação."
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="panel p-4">
          <h2 className="tech-label mb-3">Parâmetros de fabricação</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <NumField label="Diâmetro padrão (mm)" value={s.defaultToolDiameter} onChange={(v) => patch({ defaultToolDiameter: v })} />
            <NumField
              label="GAP (mm)"
              value={s.sheet.gap}
              onChange={(v) => patch({ sheet: { ...s.sheet, gap: v } })}
            />
            <NumField
              label={`GAP chapas ≥ ${s.sheet.thickGapMinThickness ?? 25} mm (mm)`}
              value={s.sheet.thickGap ?? 9}
              onChange={(v) => patch({ sheet: { ...s.sheet, thickGap: v } })}
            />
            <NumField
              label="Espessura mínima p/ GAP de chapa grossa (mm)"
              value={s.sheet.thickGapMinThickness ?? 25}
              onChange={(v) => patch({ sheet: { ...s.sheet, thickGapMinThickness: v } })}
            />
            <NumField
              label="Área mínima de sobras (mm²)"
              step="1000"
              min={1}
              value={s.sheet.offcutMinArea ?? DEFAULT_OFFCUT_MIN_AREA}
              onChange={(v) => patch({ sheet: { ...s.sheet, offcutMinArea: v } })}
            />
            <NumField
              label="Lado mínimo para fixar a sobra (mm)"
              step="1"
              min={OFFCUT_MIN_SIDE}
              value={s.sheet.offcutMinSide ?? OFFCUT_MIN_SIDE}
              onChange={(v) => patch({ sheet: { ...s.sheet, offcutMinSide: v } })}
            />
            <p className="text-xs text-muted-foreground sm:col-span-2">
              {offcutSizeRequirement(s.sheet)}
            </p>
            <label className="block text-xs sm:col-span-2">
              <span className="tech-label">Materiais com veio (separe por vírgula)</span>
              <input
                className="mt-1 h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                defaultValue={(s.grainMaterials ?? ["Savana"]).join(", ")}
                onBlur={(e) =>
                  patch({ grainMaterials: e.target.value.split(",").map((v) => v.trim()).filter(Boolean) })
                }
              />
            </label>
            <label className="block text-xs sm:col-span-2">
              <span className="tech-label">Materiais adicionais sem veio no RHEX (separe por vírgula)</span>
              <input
                className="mt-1 h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                defaultValue={(s.rhexNoGrainMaterials ?? []).join(", ")}
                onBlur={(e) =>
                  patch({ rhexNoGrainMaterials: e.target.value.split(",").map((name) => name.trim()).filter(Boolean) })
                }
              />
            </label>
            <NumField
              label="Margem (mm)"
              min={0}
              value={s.sheet.margin}
              onChange={(v) => {
                if (Number.isFinite(v) && v >= 0) patch({ sheet: { ...s.sheet, margin: v } });
              }}
            />
            <NumField label="Precisão decimal (exibição)" step="1" value={s.precision} onChange={(v) => patch({ precision: v })} />
          </div>
          <div className="mt-3 space-y-2 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={s.allowRotation} onChange={(e) => patch({ allowRotation: e.target.checked })} />
              Rotação permitida (0° / 90° / 180° / 270°, respeitando veio e fita)
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={s.grainMandatory} onChange={(e) => patch({ grainMandatory: e.target.checked })} />
              Veio obrigatório (ausência gera erro de validação)
            </label>
            <label className="flex items-center gap-2">
              Dogbone:
              <select
                value={s.dogbone}
                onChange={(e) => patch({ dogbone: e.target.value as typeof s.dogbone })}
                className="rounded border border-input bg-card px-2 py-1 text-sm"
              >
                {["OFF", "AUTO", "MANUAL"].map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </label>
            <p className="text-xs text-muted-foreground">
              Em AUTO o alívio de canto é calculado somente quando necessário, e cada alteração de geometria é registrada
              na auditoria — a geometria original nunca é modificada silenciosamente.
            </p>
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-2 text-xs">
            <Info k="Unidade" v="mm" />
            <Info k="Origem" v="canto inferior esquerdo" />
            <Info k="Escala" v="1:1" />
            <Info k="Precisão interna" v="0,01 mm (sem arredondamento em cálculo)" />
          </dl>
        </section>

        <section className="panel p-4">
          <h2 className="tech-label mb-3">Cores por operação</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {(Object.keys(colors) as (keyof OperationColors)[]).map((k) => (
              <label key={k} className="flex items-center justify-between gap-2 rounded border border-border bg-card px-2 py-1.5">
                <span className="num text-xs">{k}</span>
                <input
                  type="color"
                  value={colors[k]}
                  onChange={(e) => setColors({ ...colors, [k]: e.target.value })}
                  className="h-6 w-10 cursor-pointer rounded border border-border bg-transparent"
                />
              </label>
            ))}
          </div>
          <button
            onClick={() => (setColors(DEFAULT_COLORS), toast.success("Cores restauradas."))}
            className="mt-3 rounded border border-border bg-card px-3 py-1.5 text-xs hover:bg-secondary"
          >
            Restaurar cores padrão
          </button>

        </section>
      </div>

      <div className="mt-4">
        <FelderToolchainPanel />
      </div>
    </div>
  );
}

function Info({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded border border-border bg-card px-2 py-1.5">
      <dt className="tech-label">{k}</dt>
      <dd className="num">{v}</dd>
    </div>
  );
}
