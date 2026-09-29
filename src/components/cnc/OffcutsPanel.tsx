import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { PackagePlus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createOffcuts, deleteOffcut, listOffcuts } from "@/lib/offcuts.functions";
import { detectOffcuts, isOffcutSizeValid, OFFCUT_MIN, type Offcut } from "@/lib/cnc/offcuts";
import { useCnc } from "@/lib/cnc/store";
import { fmt } from "@/lib/cnc/geometry";

export function useOffcuts() {
  const list = useServerFn(listOffcuts);
  return useQuery({ queryKey: ["offcuts"], queryFn: () => list() });
}

/** Converte o estoque para o formato do nesting. */
export function toNestingOffcuts(rows: { id: string; material: string; thickness: number; width: number; height: number }[]): Offcut[] {
  return rows.map((r) => ({ id: r.id, material: r.material, thickness: r.thickness, width: r.width, height: r.height }));
}

export function OffcutsPanel({ useStock, onUseStockChange }: { useStock: boolean; onUseStockChange: (v: boolean) => void }) {
  const { nesting, nestingStale, project, currentProjectId } = useCnc();
  const qc = useQueryClient();
  const offcuts = useOffcuts();
  const create = useServerFn(createOffcuts);
  const del = useServerFn(deleteOffcut);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    material: project.settings.sheet.material ?? "",
    thickness: String(project.settings.sheet.thickness ?? ""),
    width: "",
    height: "",
    notes: "",
  });
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const detected = useMemo(
    () => (nesting && !nestingStale ? detectOffcuts(nesting.sheets, project.settings.sheet) : []),
    [nesting, nestingStale, project.settings.sheet],
  );

  const refresh = () => qc.invalidateQueries({ queryKey: ["offcuts"] });

  async function saveManual() {
    const width = Number(form.width.replace(",", "."));
    const height = Number(form.height.replace(",", "."));
    const thickness = Number(form.thickness.replace(",", "."));
    if (!form.material.trim()) { toast.error("Informe o material."); return; }
    if (!(thickness > 0)) { toast.error("Informe a espessura."); return; }
    if (!isOffcutSizeValid(width, height)) { toast.error(`A sobra precisa ter pelo menos ${OFFCUT_MIN} × ${OFFCUT_MIN} mm.`); return; }
    setBusy(true);
    try {
      await create({
        data: {
          items: [
            { material: form.material.trim(), thickness, width, height, source: "manual", notes: form.notes.trim() || null, originProjectId: null },
          ],
        },
      });
      toast.success("Sobra cadastrada.");
      setOpen(false);
      setForm((f) => ({ ...f, width: "", height: "", notes: "" }));
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao cadastrar");
    } finally {
      setBusy(false);
    }
  }

  async function saveDetected() {
    const items = detected
      .filter((d) => picked.has(d.key) && d.material && d.thickness)
      .map((d) => ({
        material: d.material!,
        thickness: d.thickness!,
        width: d.width,
        height: d.height,
        source: "auto" as const,
        notes: `Chapa ${d.sheetIndex} · X ${fmt(d.x)} / Y ${fmt(d.y)}`,
        originProjectId: currentProjectId,
      }));
    if (!items.length) { toast.error("Selecione sobras com material e espessura informados."); return; }
    setBusy(true);
    try {
      await create({ data: { items } });
      toast.success(`${items.length} sobra(s) salva(s) no estoque.`);
      setPicked(new Set());
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao salvar");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!confirm("Excluir esta sobra do estoque?")) return;
    try {
      await del({ data: { id } });
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao excluir");
    }
  }

  const rows = offcuts.data ?? [];

  return (
    <section className="panel mt-4 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="tech-label">Sobras em estoque</h2>
          <p className="text-xs text-muted-foreground">
            Mínimo {OFFCUT_MIN} × {OFFCUT_MIN} mm. Sobras compatíveis são usadas antes das chapas inteiras e saem do estoque ao salvar o projeto.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={useStock} onChange={(e) => onUseStockChange(e.target.checked)} />
            Usar sobras do estoque
          </label>
          <Button size="sm" onClick={() => setOpen(true)}>
            <PackagePlus className="size-4" /> Cadastrar sobra
          </Button>
        </div>
      </div>

      {offcuts.isLoading ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : offcuts.error ? (
        <p className="text-sm text-critical">Não foi possível carregar o estoque de sobras.</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhuma sobra cadastrada.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="num w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th className="py-1 pr-3">Material</th>
                <th className="py-1 pr-3">Esp.</th>
                <th className="py-1 pr-3">X × Y (mm)</th>
                <th className="py-1 pr-3">Origem</th>
                <th className="py-1 pr-3">Data</th>
                <th className="py-1" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-border">
                  <td className="py-1.5 pr-3">{r.material}</td>
                  <td className="py-1.5 pr-3">{fmt(r.thickness)}</td>
                  <td className="py-1.5 pr-3">{fmt(r.width)} × {fmt(r.height)}</td>
                  <td className="py-1.5 pr-3">{r.source === "auto" ? "Automática" : "Manual"}</td>
                  <td className="py-1.5 pr-3">{new Date(r.created_at).toLocaleDateString("pt-BR")}</td>
                  <td className="py-1.5 text-right">
                    <button onClick={() => remove(r.id)} className="rounded p-1 text-destructive hover:bg-destructive/10" title="Excluir">
                      <Trash2 className="size-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {detected.length > 0 && (
        <div className="mt-4 border-t border-border pt-3">
          <h3 className="tech-label mb-2">Sobras detectadas neste plano</h3>
          <ul className="num space-y-1 text-sm">
            {detected.map((d) => (
              <li key={d.key}>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={picked.has(d.key)}
                    onChange={(e) =>
                      setPicked((p) => {
                        const n = new Set(p);
                        if (e.target.checked) n.add(d.key);
                        else n.delete(d.key);
                        return n;
                      })
                    }
                  />
                  Chapa {d.sheetIndex} · {d.material ?? "NÃO INFORMADO"} {d.thickness ?? "?"} mm · {fmt(d.width)} × {fmt(d.height)} mm
                  <span className="text-muted-foreground">(X {fmt(d.x)} / Y {fmt(d.y)})</span>
                </label>
              </li>
            ))}
          </ul>
          <Button size="sm" className="mt-2" disabled={busy || picked.size === 0} onClick={saveDetected}>
            <Save className="size-4" /> Salvar no estoque
          </Button>
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cadastrar sobra</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Label htmlFor="oc-mat">Material</Label>
              <Input id="oc-mat" value={form.material} maxLength={200} onChange={(e) => setForm({ ...form, material: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="oc-th">Espessura (mm)</Label>
              <Input id="oc-th" inputMode="decimal" value={form.thickness} onChange={(e) => setForm({ ...form, thickness: e.target.value })} />
            </div>
            <div />
            <div>
              <Label htmlFor="oc-w">Largura X (mm)</Label>
              <Input id="oc-w" inputMode="decimal" value={form.width} onChange={(e) => setForm({ ...form, width: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="oc-h">Altura Y (mm)</Label>
              <Input id="oc-h" inputMode="decimal" value={form.height} onChange={(e) => setForm({ ...form, height: e.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="oc-n">Observação</Label>
              <Input id="oc-n" value={form.notes} maxLength={500} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">Veio no eixo Y. Mínimo {OFFCUT_MIN} × {OFFCUT_MIN} mm.</p>
          <Button onClick={saveManual} disabled={busy}>Salvar sobra</Button>
        </DialogContent>
      </Dialog>
    </section>
  );
}
