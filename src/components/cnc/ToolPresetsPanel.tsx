import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Save, Trash2 } from "lucide-react";
import type { CncTool } from "@/lib/cnc/cnc/types";
import { deleteToolPreset, listToolPresets, saveToolPreset, type ToolPreset } from "@/lib/tool-presets.functions";

/** Conjuntos nomeados de ferramentas (por máquina), salvos na conta do usuário. */
export function ToolPresetsPanel({ tools, onApply }: { tools: CncTool[]; onApply: (tools: CncTool[]) => void }) {
  const list = useServerFn(listToolPresets);
  const saveFn = useServerFn(saveToolPreset);
  const delFn = useServerFn(deleteToolPreset);
  const [presets, setPresets] = useState<ToolPreset[]>([]);
  const [selected, setSelected] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    try {
      setPresets(await list());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao carregar conjuntos de ferramentas.");
    }
  };
  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const current = presets.find((p) => p.id === selected) ?? null;

  const doSave = async (presetName: string) => {
    const n = presetName.trim();
    if (!n) { toast.error("Informe um nome para o conjunto."); return; }
    if (tools.length === 0) { toast.error("Não há ferramentas para salvar."); return; }
    if (presets.some((p) => p.name === n) && current?.name !== n && !window.confirm(`Substituir o conjunto "${n}"?`)) return;
    setBusy(true);
    try {
      await saveFn({ data: { name: n, tools } });
      toast.success(`Conjunto "${n}" salvo com ${tools.length} ferramenta(s).`);
      setName("");
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao salvar.");
    } finally {
      setBusy(false);
    }
  };

  const apply = () => {
    if (!current) return;
    if (tools.length > 0 && !window.confirm(`Trocar as ${tools.length} ferramenta(s) atuais pelo conjunto "${current.name}"?`)) return;
    onApply(structuredClone(current.tools));
    toast.success(`Conjunto "${current.name}" aplicado (${current.tools.length} ferramenta(s)).`);
  };

  const remove = async () => {
    if (!current || !window.confirm(`Excluir o conjunto "${current.name}"?`)) return;
    setBusy(true);
    try {
      await delFn({ data: { id: current.id } });
      setSelected("");
      await refresh();
      toast.success("Conjunto excluído.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao excluir.");
    } finally {
      setBusy(false);
    }
  };

  const btn = "flex items-center gap-1 rounded border border-border px-2 py-1 text-xs hover:bg-secondary disabled:opacity-40";
  return (
    <div className="mb-3 space-y-2 rounded border border-border bg-card p-2">
      <p className="tech-label">Conjuntos de ferramentas por máquina</p>
      <div className="flex flex-wrap items-center gap-2">
        <select className="min-w-48 rounded border border-input bg-card px-2 py-1 text-sm" value={selected} onChange={(e) => setSelected(e.target.value)}>
          <option value="">{presets.length ? "— escolher conjunto —" : "Nenhum conjunto salvo"}</option>
          {presets.map((p) => (
            <option key={p.id} value={p.id}>{p.name} ({p.tools.length})</option>
          ))}
        </select>
        <button type="button" className={btn} disabled={!current || busy} onClick={apply}>Aplicar</button>
        <button type="button" className={btn} disabled={!current || busy} onClick={() => current && void doSave(current.name)}>
          <Save className="size-3.5" /> Atualizar com a lista atual
        </button>
        <button type="button" aria-label="Excluir conjunto" className={btn} disabled={!current || busy} onClick={() => void remove()}>
          <Trash2 className="size-3.5" />
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          className="rounded border border-input bg-card px-2 py-1 text-sm"
          placeholder="Nome (ex.: Raizen Solid, Mach Duo)"
          maxLength={120}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="button" className={btn} disabled={busy} onClick={() => void doSave(name)}>
          <Save className="size-3.5" /> Salvar lista atual como conjunto
        </button>
      </div>
    </div>
  );
}
