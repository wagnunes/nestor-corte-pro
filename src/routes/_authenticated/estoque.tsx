import { createFileRoute, Link } from '@tanstack/react-router'
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowDown, ArrowUp, Package, Plus, Printer, ScanBarcode, Trash2, Unlock } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/cnc/AppShell";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createOffcuts, deleteOffcut, listAllOffcuts, releaseOffcutReservation } from "@/lib/offcuts.functions";
import { labelsHtml, type LabelData } from "@/lib/cnc/labels";
import { isOffcutSizeValid, offcutSizeRequirement } from "@/lib/cnc/offcuts";
import { parseOffcutBarcode } from "@/lib/cnc/offcut-barcode";
import { useCnc } from "@/lib/cnc/store";
import { fmt } from "@/lib/cnc/geometry";
import { cn } from "@/lib/utils";

interface OffcutRow {
  id: string;
  material: string;
  thickness: number;
  width: number;
  height: number;
  source: string;
  notes: string | null;
  origin_project_id: string | null;
  consumed_at: string | null;
  consumed_project_id: string | null;
  reserved_project_id: string | null;
  reserved_at: string | null;
  created_at: string;
}

type SortKey = "material" | "thickness" | "width" | "height" | "area" | "created_at";
type Situacao = "available" | "reserved" | "consumed" | "all";

const MAX_OFFCUT_QUANTITY = 200; // Limite de itens por chamada de createOffcuts.
const EMPTY_OFFCUT_FORM = { material: "", thickness: "", width: "", height: "", notes: "", quantity: "1" };

const num = (v: string) => {
  const n = Number(v.replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
};

export const Route = createFileRoute("/_authenticated/estoque")({
  head: () => ({
    meta: [
      { title: "Estoque de sobras — Nestor Corte Pro" },
      {
        name: "description",
        content:
          "Consulte, filtre e ordene as sobras de chapa cadastradas por material, espessura e dimensões.",
      },
      { property: "og:title", content: "Estoque de sobras — Nestor Corte Pro" },
      { property: "og:description", content: "Consulta, filtros e ordenação do estoque de sobras de chapa." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: EstoquePage,
});

function EstoquePage() {
  const listAll = useServerFn(listAllOffcuts);
  const del = useServerFn(deleteOffcut);
  const create = useServerFn(createOffcuts);
  const releaseReserved = useServerFn(releaseOffcutReservation);
  const qc = useQueryClient();
  const { pieces, project } = useCnc();
  const { data, isLoading, error } = useQuery({
    queryKey: ["offcuts", "all"],
    queryFn: () => listAll(),
  });

  const [q, setQ] = useState("");
  const [thickness, setThickness] = useState("");
  const [source, setSource] = useState<Situacao | "all">("all");
  const [minX, setMinX] = useState("");
  const [minY, setMinY] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({
    key: "created_at",
    dir: "desc",
  });

  const rows = data ?? [];
  const knownMaterials = useMemo(() => [...new Set([
    ...rows.map((r) => r.material),
    ...pieces.map((p) => p.material),
    project.settings.sheet.material ?? "",
  ].map((x) => x.trim()).filter(Boolean))], [rows, pieces, project.settings.sheet.material]);

  const thicknesses = useMemo(
    () => Array.from(new Set(rows.map((r) => r.thickness))).sort((a, b) => a - b),
    [rows],
  );

  const filtered = useMemo(() => {
    const qx = q.trim().toLowerCase();
    const minW = num(minX);
    const minH = num(minY);
    const th = num(thickness);
    return rows.filter((r) => {
      if (source === "available" && (r.consumed_at || r.reserved_project_id)) return false;
      if (source === "reserved" && (!r.reserved_project_id || r.consumed_at)) return false;
      if (source === "consumed" && !r.consumed_at) return false;
      if (qx && !r.material.toLowerCase().includes(qx)) return false;
      if (th !== null && r.thickness !== th) return false;
      if (minW !== null && r.width < minW) return false;
      if (minH !== null && r.height < minH) return false;
      return true;
    });
  }, [rows, q, thickness, source, minX, minY]);

  const sorted = useMemo(() => {
    const dir = sort.dir === "asc" ? 1 : -1;
    const by: Record<SortKey, (a: OffcutRow, b: OffcutRow) => number> = {
      material: (a, b) => a.material.localeCompare(b.material, "pt-BR"),
      thickness: (a, b) => a.thickness - b.thickness,
      width: (a, b) => a.width - b.width,
      height: (a, b) => a.height - b.height,
      area: (a, b) => a.width * a.height - b.width * b.height,
      created_at: (a, b) => a.created_at.localeCompare(b.created_at),
    };
    return [...filtered].sort((a, b) => by[sort.key](a, b) * dir);
  }, [filtered, sort]);

  const totalArea = sorted.reduce((acc, r) => acc + (r.width * r.height) / 1e6, 0);
  const availableArea = sorted
    .filter((r) => !r.consumed_at && !r.reserved_project_id)
    .reduce((acc, r) => acc + (r.width * r.height) / 1e6, 0);

  function toggleSort(key: SortKey) {
    setSort((s) =>
      s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "material" ? "asc" : "desc" },
    );
  }

  async function remove(id: string) {
    if (!confirm("Excluir esta sobra do estoque?")) return;
    try {
      await del({ data: { id } });
      await qc.invalidateQueries({ queryKey: ["offcuts"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao excluir");
    }
  }

  function printStockLabel(row: OffcutRow) {
    const label: LabelData = {
      key: row.id, code: row.id, offcutId: row.id, module: "SOBRA",
      client: "", project: "Estoque", piece: "SOBRA",
      length: row.width, width: row.height, thickness: row.thickness,
      material: row.material, sheetLabel: "Estoque", instanceLabel: "SOBRA",
      banding: { top: false, bottom: false, left: false, right: false },
      grain: "none", operations: [], contour: null,
    };
    const content = labelsHtml([label], { widthMm: 100, heightMm: 70 });
    const popup = window.open("", "_blank");
    if (!popup) {
      toast.error("Permita pop-ups para imprimir a etiqueta com ID único.");
      return;
    }
    popup.document.write(content);
    popup.document.close();
    popup.focus();
    setTimeout(() => popup.print(), 400);
  }

  async function release(row: OffcutRow) {
    if (!row.reserved_project_id || !window.confirm(
      `Liberar a reserva de ${row.material} ${row.width}×${row.height} mm? Faça isso apenas se o corte foi cancelado.`,
    )) return;
    try {
      const result = await releaseReserved({ data: { id: row.id } });
      await qc.invalidateQueries({ queryKey: ["offcuts"] });
      toast.success(result.released ? "Reserva liberada. O nesting do projeto foi invalidado e precisa ser reprocessado." : "Esta sobra já estava disponível.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao liberar reserva.");
    }
  }

  const sizeSettings = project.settings.sheet;
  const [dialogOpen, setDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(EMPTY_OFFCUT_FORM);
  const [barcodeText, setBarcodeText] = useState("");
  const [barcodeFeedback, setBarcodeFeedback] = useState<{ type: "success" | "warning" | "error"; text: string } | null>(null);

  function openDialog() {
    resetForm();
    setDialogOpen(true);
  }

  function readBarcode() {
    const barcode = parseOffcutBarcode(barcodeText, knownMaterials);
    if (!barcode) {
      setBarcodeFeedback({
        type: "error",
        text: "Código não reconhecido. Leia uma etiqueta SOBRA com largura, altura, espessura e material.",
      });
      return;
    }
    setForm((f) => ({
      ...f,
      width: String(barcode.width),
      height: String(barcode.height),
      thickness: String(barcode.thickness),
      material: barcode.material,
    }));
    setBarcodeFeedback(barcode.materialNeedsReview
      ? {
        type: "warning",
        text: `Medidas preenchidas. Confira e selecione o material antes de salvar. O leitor enviou: "${barcode.scannedMaterial || "sem material"}".`,
      }
      : {
        type: "success",
        text: "Medidas e material reconhecidos. Confira os dados e a quantidade antes de salvar.",
      });
  }


  function resetForm() {
    setForm(EMPTY_OFFCUT_FORM);
    setBarcodeText("");
    setBarcodeFeedback(null);
  }

  async function save() {
    if (saving) return;
    const material = form.material.trim();
    const th = num(form.thickness);
    const w = num(form.width);
    const h = num(form.height);
    const quantity = Number(form.quantity);
    if (!material) {
      toast.error("Informe o material da sobra.");
      return;
    }
    if (th === null) {
      toast.error("Informe uma espessura válida (mm).");
      return;
    }
    if (w === null || h === null || !isOffcutSizeValid(w, h, sizeSettings)) {
      toast.error(offcutSizeRequirement(sizeSettings));
      return;
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_OFFCUT_QUANTITY) {
      toast.error(`Informe uma quantidade inteira entre 1 e ${MAX_OFFCUT_QUANTITY}.`);
      return;
    }
    const matchingCount = rows.filter((r) =>
      r.consumed_at === null && r.material.trim().toLocaleLowerCase("pt-BR") === material.toLocaleLowerCase("pt-BR") &&
      r.thickness === th && r.width === w && r.height === h).length;
    if (matchingCount > 0 &&
        !window.confirm(`Já há ${matchingCount} unidade(s) no estoque com estas medidas, espessura e material. Confirma o cadastro de mais ${quantity} unidade(s)?`)) {
      return;
    }
    setSaving(true);
    try {
      const notes = form.notes.trim() || null;
      const { count } = await create({
        data: {
          sizeSettings,
          items: Array.from({ length: quantity }, () => ({
            material,
            thickness: th,
            width: w,
            height: h,
            source: "manual" as const,
            notes,
            originProjectId: null,
          })),
        },
      });
      await qc.invalidateQueries({ queryKey: ["offcuts"] });
      toast.success(count === 1 ? "Sobra cadastrada no estoque." : `${count} sobras cadastradas no estoque.`);
      setDialogOpen(false);
      resetForm();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao cadastrar a sobra");
    } finally {
      setSaving(false);
    }
  }

  function Th({ label, k, className }: { label: string; k: SortKey; className?: string }) {
    const active = sort.key === k;
    return (
      <th className={cn("tech-label border-b border-border p-2 text-left", className)}>
        <button
          type="button"
          onClick={() => toggleSort(k)}
          className={cn("inline-flex items-center gap-1 uppercase hover:text-foreground", active && "text-foreground")}
          aria-label={`Ordenar por ${label}`}
        >
          {label}
          {active &&
            (sort.dir === "asc" ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden />)}
        </button>
      </th>
    );
  }

  return (
    <div className="offcut-stock-page">
      <PageHeader
        title="Estoque de sobras"
        description="Sobras cadastradas, reservas do nesting e baixas por bipagem na produção."
        actions={
          <div className="flex items-center gap-3">
            <span className="tech-label flex items-center gap-2">
              <Package className="size-4" /> {sorted.length} sobra(s)
            </span>
            <Button asChild size="sm" variant="outline"><Link to="/producao"><ScanBarcode className="size-4" /> Bipar na produção</Link></Button>
            <Button size="sm" variant="outline" onClick={openDialog}>
              <ScanBarcode className="size-4" /> Ler etiqueta
            </Button>
            <Button size="sm" onClick={openDialog}>
              <Plus className="size-4" /> Cadastrar sobra
            </Button>
          </div>
        }
      />

      <Dialog open={dialogOpen} onOpenChange={(open) => { if (!saving) setDialogOpen(open); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cadastrar sobra</DialogTitle>
            <DialogDescription>
              {offcutSizeRequirement(sizeSettings)}{" "}
              Leia o código de barras ou preencha os dados manualmente.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="rounded border border-border bg-secondary/30 p-3">
              <Label htmlFor="oc-barcode">Código de barras da etiqueta SOBRA</Label>
              <p className="mb-2 text-xs text-muted-foreground">
                Posicione o cursor, leia com o leitor USB e pressione Enter (ou use Preencher).
              </p>
              <div className="flex items-center gap-2">
                <Input
                  id="oc-barcode"
                  autoFocus
                  autoComplete="off"
                  placeholder="1579-780-25-JEQUITIBA TREND"
                  value={barcodeText}
                  onChange={(e) => {
                    setBarcodeText(e.target.value);
                    setBarcodeFeedback(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      readBarcode();
                    }
                  }}
                  aria-label="Ler código de barras da sobra"
                />
                <Button type="button" variant="outline" onClick={readBarcode} disabled={!barcodeText.trim()}>
                  <ScanBarcode className="size-4" /> Preencher
                </Button>
              </div>
              {barcodeFeedback && (
                <p role="status" className={`mt-2 text-xs ${barcodeFeedback.type === "error" ? "text-destructive"
                  : barcodeFeedback.type === "warning" ? "text-warning" : "text-success"}`}>
                  {barcodeFeedback.text}
                </p>
              )}
            </div>
            <div>
              <Label htmlFor="oc-material">Material</Label>
              <Input
                id="oc-material"
                list="offcut-known-materials"
                maxLength={200}
                placeholder="Ex.: MDF Branco TX"
                value={form.material}
                onChange={(e) => setForm((f) => ({ ...f, material: e.target.value }))}
              />
              <datalist id="offcut-known-materials">
                {knownMaterials.map((m) => <option key={m} value={m} />)}
              </datalist>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div>
                <Label htmlFor="oc-thickness">Espessura (mm)</Label>
                <Input
                  id="oc-thickness"
                  inputMode="decimal"
                  placeholder="18"
                  value={form.thickness}
                  onChange={(e) => setForm((f) => ({ ...f, thickness: e.target.value }))}
                />
              </div>
              <div>
                <Label htmlFor="oc-width">Largura X (mm)</Label>
                <Input
                  id="oc-width"
                  inputMode="decimal"
                  placeholder="≥ 100"
                  value={form.width}
                  onChange={(e) => setForm((f) => ({ ...f, width: e.target.value }))}
                />
              </div>
              <div>
                <Label htmlFor="oc-height">Altura Y (mm)</Label>
                <Input
                  id="oc-height"
                  inputMode="decimal"
                  placeholder="≥ 100"
                  value={form.height}
                  onChange={(e) => setForm((f) => ({ ...f, height: e.target.value }))}
                />
              </div>
              <div>
                <Label htmlFor="oc-quantity">Quantidade</Label>
                <Input
                  id="oc-quantity"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={MAX_OFFCUT_QUANTITY}
                  step={1}
                  value={form.quantity}
                  onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))}
                />
              </div>
            </div>
            <div>
              <Label htmlFor="oc-notes">Observação (opcional)</Label>
              <Input
                id="oc-notes"
                maxLength={500}
                placeholder="Ex.: sobra do projeto cozinha"
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving ? "Salvando…" : Number(form.quantity) > 1 ? "Salvar sobras" : "Salvar sobra"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <section className="panel stock-filters mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
        <div>
          <Label htmlFor="es-mat">Material</Label>
          <Input id="es-mat" placeholder="Buscar material…" maxLength={200} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="es-th">Espessura (mm)</Label>
          <select
            id="es-th"
            value={thickness}
            onChange={(e) => setThickness(e.target.value)}
            className="h-9 w-full rounded-md border border-border bg-transparent px-2 text-sm"
          >
            <option value="">Todas</option>
            {thicknesses.map((t) => (
              <option key={t} value={String(t)}>
                {fmt(t)} mm
              </option>
            ))}
          </select>
        </div>
        <div>
          <Label htmlFor="es-src">Situação</Label>
          <select
            id="es-src"
            value={source}
            onChange={(e) => setSource(e.target.value as Situacao | "all")}
            className="h-9 w-full rounded-md border border-border bg-transparent px-2 text-sm"
          >
            <option value="all">Todas</option>
            <option value="available">Disponíveis</option>
            <option value="reserved">Reservadas</option>
            <option value="consumed">Já usadas</option>
          </select>
        </div>
        <div>
          <Label htmlFor="es-w">Largura X mínima (mm)</Label>
          <Input id="es-w" inputMode="decimal" value={minX} onChange={(e) => setMinX(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="es-h">Altura Y mínima (mm)</Label>
          <Input id="es-h" inputMode="decimal" value={minY} onChange={(e) => setMinY(e.target.value)} />
        </div>
      </section>

      <p className="num stock-summary mb-3 text-sm text-muted-foreground">
        {sorted.length} sobra(s) · área listada {fmt(totalArea, 3)} m² · área disponível {fmt(availableArea, 3)} m²
      </p>

      {isLoading ? (
        <p className="panel p-4 text-sm text-muted-foreground">Carregando…</p>
      ) : error ? (
        <p className="panel p-4 text-sm text-critical">Não foi possível carregar o estoque de sobras.</p>
      ) : sorted.length === 0 ? (
        <p className="panel p-4 text-sm text-muted-foreground">Nenhuma sobra corresponde aos filtros.</p>
      ) : (
        <div className="panel overflow-x-auto">
          <table className="offcut-stock-table num w-full border-collapse text-sm">
            <thead>
              <tr className="bg-secondary">
                <Th label="Material" k="material" />
                <Th label="Esp." k="thickness" />
                <Th label="X (mm)" k="width" />
                <Th label="Y (mm)" k="height" />
                <Th label="Área" k="area" />
                <th className="tech-label border-b border-border p-2 text-left">Origem</th>
                <th className="tech-label border-b border-border p-2 text-left">Situação</th>
                <Th label="Cadastrada" k="created_at" />
                <th className="tech-label border-b border-border p-2 text-left">Observação</th>
                <th className="tech-label border-b border-border p-2" />
              </tr>
            </thead>
            <tbody>
              {sorted.map((r) => (
                <tr key={r.id} className="odd:bg-card">
                  <td className="border-b border-border p-2 font-medium">{r.material}</td>
                  <td className="border-b border-border p-2">{fmt(r.thickness)} mm</td>
                  <td className="border-b border-border p-2">{fmt(r.width)}</td>
                  <td className="border-b border-border p-2">{fmt(r.height)}</td>
                  <td className="border-b border-border p-2">{fmt((r.width * r.height) / 1e6, 3)} m²</td>
                  <td className="border-b border-border p-2">{r.source === "auto" ? "Automática" : "Manual"}</td>
                  <td className="border-b border-border p-2">
                    <span className="stock-state" data-state={r.consumed_at ? "consumed" : r.reserved_project_id ? "reserved" : "available"}>{r.consumed_at ? "Consumida" : r.reserved_project_id ? "Reservada" : "Disponível"}</span>
                  </td>
                  <td className="border-b border-border p-2">{new Date(r.created_at).toLocaleDateString("pt-BR")}</td>
                  <td className="border-b border-border p-2 max-w-64 truncate text-muted-foreground" title={r.notes ?? undefined}>
                    {r.notes || "—"}
                  </td>
                  <td className="border-b border-border p-2 text-right">
                    <div className="flex items-center justify-end gap-1">
                      <button type="button" onClick={() => printStockLabel(r)}
                        className="rounded p-1 hover:bg-secondary" title="Imprimir etiqueta de ID único"
                        aria-label={`Imprimir etiqueta de ID único da sobra ${r.material}`}>
                        <Printer className="size-4" />
                      </button>
                      {r.reserved_project_id && !r.consumed_at && (
                        <button type="button" onClick={() => void release(r)}
                          className="rounded p-1 hover:bg-secondary" title="Liberar reserva após cancelamento"
                          aria-label={`Liberar reserva da sobra ${r.material}`}>
                          <Unlock className="size-4" />
                        </button>
                      )}
                    <button
                      onClick={() => remove(r.id)}
                      className="rounded p-1 text-destructive hover:bg-destructive/10"
                      title="Excluir"
                      aria-label={`Excluir sobra ${r.material} ${fmt(r.width)} × ${fmt(r.height)} mm`}
                    >
                      <Trash2 className="size-4" />
                    </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
