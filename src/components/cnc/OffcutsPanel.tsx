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
import { detectOffcuts, isOffcutSizeValid, offcutMinArea, type Offcut } from "@/lib/cnc/offcuts";
import {allowsGeneratedOffcutsForMaterial, filterGeneratedOffcuts} from "@/lib/cnc/offcut-generation";
import { useCnc } from "@/lib/cnc/store";
import { fmt } from "@/lib/cnc/geometry";

export function useOffcuts() {
  const list = useServerFn(listOffcuts);
  const { currentProjectId } = useCnc();
  return useQuery({
    queryKey: ["offcuts", "active", currentProjectId],
    queryFn: () => list({ data: { projectId: currentProjectId } }),
  });
}

/** Converte o estoque para o formato do nesting. */
export function toNestingOffcuts(rows: { id: string; material: string; thickness: number; width: number; height: number }[]): Offcut[] {
  return rows.map((r) => ({ id: r.id, material: r.material, thickness: r.thickness, width: r.width, height: r.height }));
}

export function OffcutsPanel({ useStock, onUseStockChange, compact = false }: { useStock: boolean; onUseStockChange: (v: boolean) => void; compact?: boolean }) {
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
  /** Nome do material digitado para cada sobra detectada (ex.: "branco TX"). */
  const [editedMaterial, setEditedMaterial] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const allDetected = useMemo(
    () => (nesting && !nestingStale ? detectOffcuts(nesting.sheets, project.settings.sheet) : []),
    [nesting, nestingStale, project.settings.sheet],
  );
  const detected=useMemo(()=>filterGeneratedOffcuts(allDetected,project.settings,nesting?.sheets),
    [allDetected,project.settings]);

  const refresh = () => qc.invalidateQueries({ queryKey: ["offcuts"] });

  async function saveManual() {
    const width = Number(form.width.replace(",", "."));
    const height = Number(form.height.replace(",", "."));
    const thickness = Number(form.thickness.replace(",", "."));
    if (!form.material.trim()) { toast.error("Informe o material."); return; }
    if (!(thickness > 0)) { toast.error("Informe a espessura."); return; }
    if (!isOffcutSizeValid(width, height, offcutMinArea(project.settings.sheet))) { toast.error(`A sobra precisa ter pelo menos ${offcutMinArea(project.settings.sheet).toLocaleString("pt-BR")} mm² (lados ≥ 100 mm).`); return; }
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
      .filter((d) => picked.has(d.key))
      .map((d) => {
        const material = (editedMaterial[d.key] ?? d.material ?? project.settings.sheet.material ?? "").trim();
        const thRaw = d.thickness ?? Number(project.settings.sheet.thickness);
        const thickness = Number.isFinite(thRaw) && thRaw > 0 ? thRaw : null;
        return { d, material, thickness };
      })
      .filter((it) => it.material.length > 0 && it.thickness !== null
        && allowsGeneratedOffcutsForMaterial(it.material,project.settings))
      .map((it) => ({
        material: it.material,
        thickness: it.thickness!,
        width: it.d.width,
        height: it.d.height,
        source: "auto" as const,
        notes: `Chapa ${it.d.sheetIndex} · X ${fmt(it.d.x)} / Y ${fmt(it.d.y)}`,
        originProjectId: currentProjectId,
      }));
    if (!items.length) { toast.error("Nenhuma sobra selecionada atende ao material autorizado. Verifique a geração de sobras e o nome do material."); return; }
    setBusy(true);
    try {
      await create({ data: { items } });
      toast.success(`${items.length} sobra(s) salva(s) no estoque.`);
      setPicked(new Set());
      setEditedMaterial({});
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
    <section className={compact ? "min-w-0 border-t border-border pt-3" : "panel mt-4 p-4"}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="tech-label">Sobras em estoque</h2>
          <p className="text-xs text-muted-foreground">
            Mínimo {offcutMinArea(project.settings.sheet).toLocaleString("pt-BR")} mm². Sobras compatíveis ficam reservadas ao salvar o plano. A baixa acontece somente ao bipar o ID na Produção.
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
                    <Button variant="ghost" size="icon" onClick={() => remove(r.id)} className="size-7 text-destructive" title="Excluir" aria-label={`Excluir sobra ${r.material}`}>
                      <Trash2 className="size-4" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {nesting && !nestingStale && allDetected.length>0 && detected.length===0 && (
        <p className="mt-3 text-xs text-muted-foreground" role="status">
          Nenhuma sobra deste plano corresponde à configuração de geração de sobras.
          O aproveitamento das chapas e o uso de sobras existentes não mudam.
        </p>
      )}
      {detected.length > 0 && (
        <div className="mt-4 border-t border-border pt-3">
          <h3 className="tech-label mb-2">Sobras detectadas neste plano</h3>
          <p className="mb-2 text-xs text-muted-foreground">Informe o nome do material de cada sobra (ex.: branco TX) antes de salvar.</p>
          <ul className="num space-y-1.5 text-sm">
            {detected.map((d) => (
              <li key={d.key} className="flex flex-wrap items-center gap-2">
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
                  Chapa {d.sheetIndex} · {fmt(d.thickness ?? project.settings.sheet.thickness ?? 0)} mm · {fmt(d.width)} × {fmt(d.height)} mm
                  <span className="text-muted-foreground">(X {fmt(d.x)} / Y {fmt(d.y)})</span>
                </label>
                <Input
                  value={editedMaterial[d.key] ?? d.material ?? project.settings.sheet.material ?? ""}
                  onChange={(e) => setEditedMaterial((p) => ({ ...p, [d.key]: e.target.value }))}
                  placeholder="Nome do material (ex.: branco TX)"
                  maxLength={200}
                  className="h-8 max-w-56"
                  aria-label={`Nome do material da sobra da chapa ${d.sheetIndex}`}
                />
              </li>
            ))}
          </ul>
          <Button size="sm" className="mt-2" disabled={busy || !detected.some(d=>picked.has(d.key))} onClick={saveDetected}>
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
          <p className="text-xs text-muted-foreground">Veio no eixo Y. Mínimo {offcutMinArea(project.settings.sheet).toLocaleString("pt-BR")} mm².</p>
          <Button onClick={saveManual} disabled={busy}>Salvar sobra</Button>
        </DialogContent>
      </Dialog>
    </section>
  );
}
