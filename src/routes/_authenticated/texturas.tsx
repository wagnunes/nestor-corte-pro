import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, FolderOpen, Palette, Pencil, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { PageHeader } from "@/components/cnc/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { useCnc } from "@/lib/cnc/store";
import { currentTextureOrganizationId, fetchNestingTextures, saveMaterialTexture, materialKey, importerFolderForFile, TEXTURE_FOLDERS, type TextureFolderId } from "@/lib/cnc/material-textures";
import { assertAliasAvailable, materialAliasKey, resolveMaterialTexture } from "@/lib/cnc/material-texture-matcher";

export const Route = createFileRoute("/_authenticated/texturas")({
  head: () => ({
    meta: [
      { title: "Biblioteca de texturas · Nestor Corte Pro" },
      { name: "description", content: "Cadastro de texturas e cores dos materiais das chapas." },
      { property: "og:title", content: "Biblioteca de texturas · Nestor Corte Pro" },
      { property: "og:description", content: "Cadastro de texturas e cores dos materiais das chapas." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: TexturasPage,
});

const CATEGORIES = [
  { value: "madeirado", label: "Madeirado" },
  { value: "unicolor", label: "Unicolor" },
  { value: "pedra", label: "Pedra" },
  { value: "tecido", label: "Tecido" },
  { value: "outros", label: "Outros" },
] as const;
const GRAIN = [
  { value: "vertical", label: "Vertical (Y)" },
  { value: "horizontal", label: "Horizontal (X)" },
  { value: "none", label: "Sem veio" },
] as const;

const formSchema = z.object({
  name: z.string().trim().min(1, "Informe o nome do material").max(200),
  brand: z.string().trim().max(120),
  category: z.enum(["madeirado", "unicolor", "pedra", "tecido", "outros"]),
  color_hex: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Cor inválida"),
  grain_direction: z.enum(["vertical", "horizontal", "none"]),
});

interface TextureRow {
  id: string;
  name: string;
  brand: string | null;
  category: string;
  color_hex: string;
  texture_path: string | null;
  grain_direction: string;
  url: string | null;
  aliases?: string[];
}

async function fetchTextures(): Promise<TextureRow[]> {
  const rows = await fetchNestingTextures();
  return rows.map((r) => ({ ...r, brand: r.brand ?? null, category: r.category ?? "unicolor" }));
}

const EMPTY = { name: "", brand: "", category: "unicolor", color_hex: "#d9d9d9", grain_direction: "vertical" };

function TexturasPage() {
  const qc = useQueryClient();
  const { data = [], isLoading, error } = useQuery({ queryKey: ["textures"], queryFn: fetchTextures });
  const { pieces } = useCnc();
  const [form, setForm] = useState<typeof EMPTY>(EMPTY);
  const [file, setFile] = useState<File | null>(null);
  const [editing, setEditing] = useState<TextureRow | null>(null);
  const [search, setSearch] = useState("");
  const [cat, setCat] = useState("todas");
  const [linkImported, setLinkImported] = useState("");
  const [linkTextureId, setLinkTextureId] = useState("");

  const projectMaterials = useMemo(() => {
    const names = new Map<string, { name: string; folder: TextureFolderId }>();
    for (const piece of pieces) {
      const name = (piece.material ?? "").trim();
      if (!name || /^n[aã]o informado$/i.test(name)) continue;
      const key = materialAliasKey(name);
      const folder = importerFolderForFile(piece.origin?.file);
      const previous = names.get(key);
      if (!previous || (previous.folder === "outras" && folder !== "outras")) names.set(key, { name, folder });
    }
    return [...names.values()].map((m) => {
      const match = resolveMaterialTexture(m.name, data);
      return { ...m, has: !!match.texture?.url, match };
    }).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  }, [pieces, data]);
  const unmatchedMaterials = projectMaterials.filter((m) => !m.has);

  const link = useMutation({
    mutationFn: async () => {
      const imported = unmatchedMaterials.find((m) => m.name === linkImported);
      const texture = data.find((t) => t.id === linkTextureId);
      if (!imported || !texture?.texture_path) throw new Error("Selecione um material sem textura e uma imagem existente.");
      assertAliasAvailable(imported.name, texture.id, data);
      const key = materialAliasKey(imported.name);
      const aliases = (texture.aliases ?? []).some((name) => materialAliasKey(name) === key)
        ? texture.aliases ?? [] : [...(texture.aliases ?? []), imported.name];
      const orgId = await currentTextureOrganizationId();
      const { data: updated, error } = await supabase.from("material_textures")
        .update({ aliases }).eq("id", texture.id).eq("organization_id", orgId).select("id").single();
      if (error || !updated) throw error ?? new Error("Não foi possível salvar a associação.");
    },
    onSuccess: () => {
      toast.success("Associação de material salva para futuras importações.");
      setLinkImported(""); setLinkTextureId("");
      void qc.invalidateQueries({ queryKey: ["textures"] });
      void qc.invalidateQueries({ queryKey: ["nesting-textures"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const resetForm = () => { setForm(EMPTY); setFile(null); setEditing(null); };

  const save = useMutation({
    mutationFn: async () => {
      const parsed = formSchema.safeParse(form);
      if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Dados inválidos");
      const key = materialKey(parsed.data.name);
      if (data.some((t) => t.id !== editing?.id && materialKey(t.name) === key))
        throw new Error("Já existe uma textura com esse nome");
      await saveMaterialTexture({
        name: parsed.data.name, file, colorHex: parsed.data.color_hex,
        grain: parsed.data.grain_direction, brand: parsed.data.brand, category: parsed.data.category,
        existingId: editing?.id, existingPath: editing?.texture_path,
      });
    },
    onSuccess: () => {
      toast.success(editing ? "Textura atualizada" : "Textura cadastrada");
      resetForm();
      qc.invalidateQueries({ queryKey: ["textures"] });
      qc.invalidateQueries({ queryKey: ["nesting-textures"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: async (row: TextureRow) => {
      const orgId = await currentTextureOrganizationId();
      const { data: deleted, error } = await supabase.from("material_textures")
        .delete().eq("id", row.id).eq("organization_id", orgId).select("id").single();
      if (error || !deleted) throw error ?? new Error("Não foi possível excluir a textura.");
      if (row.texture_path) await supabase.storage.from("textures").remove([row.texture_path]);
    },
    onSuccess: () => {
      toast.success("Textura excluída");
      qc.invalidateQueries({ queryKey: ["textures"] });
      qc.invalidateQueries({ queryKey: ["nesting-textures"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.filter(
      (r) =>
        (cat === "todas" || r.category === cat) &&
        (!q || r.name.toLowerCase().includes(q) || (r.brand ?? "").toLowerCase().includes(q)),
    );
  }, [data, search, cat]);

  /** Texturas agrupadas na pasta do importador que trouxe o material do projeto aberto. */
  const grouped = useMemo(() => {
    const folderOf = new Map<string, TextureFolderId>();
    for (const m of projectMaterials) if (m.match.texture) folderOf.set(m.match.texture.id, m.folder);
    const groups = new Map<TextureFolderId, TextureRow[]>();
    for (const t of filtered) {
      const folder = folderOf.get(t.id) ?? "outras";
      const list = groups.get(folder);
      if (list) list.push(t);
      else groups.set(folder, [t]);
    }
    return TEXTURE_FOLDERS.map((f) => ({ ...f, items: groups.get(f.id) ?? [] })).filter((f) => f.items.length > 0);
  }, [filtered, projectMaterials]);

  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));
  const selectCls = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm";

  return (
    <div className="textures-page space-y-4">
      <PageHeader title="Biblioteca de texturas" description="Cores e texturas dos materiais, usadas na visualização das peças." />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className="space-y-3 rounded-md border border-border bg-card p-3">
          <div className="flex flex-wrap gap-2">
            <Input className="max-w-xs" placeholder="Buscar por nome ou fabricante" value={search} onChange={(e) => setSearch(e.target.value)} />
            <select className={`${selectCls} max-w-[180px]`} value={cat} onChange={(e) => setCat(e.target.value)}>
              <option value="todas">Todas as categorias</option>
              {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
            <span className="num self-center text-xs text-muted-foreground">{filtered.length} de {data.length}</span>
          </div>
          {isLoading && <p className="text-sm text-muted-foreground">Carregando…</p>}
          {error && <p className="text-sm text-critical">Erro ao carregar: {(error as Error).message}</p>}
          {!isLoading && !filtered.length && <p className="text-sm text-muted-foreground">Nenhuma textura cadastrada.</p>}
          {grouped.map((g) => (
          <section key={g.id} className="space-y-2">
            <h3 className="flex items-center gap-2 border-b border-border pb-1 text-sm font-semibold">
              <FolderOpen className="size-4 text-muted-foreground" /> {g.label}
              <span className="num text-xs font-normal text-muted-foreground">{g.items.length}</span>
            </h3>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-3">
            {g.items.map((r) => (
              <div key={r.id} className="overflow-hidden rounded-md border border-border bg-background">
                <div
                  className="h-28 w-full bg-cover bg-center"
                  style={{ backgroundColor: r.color_hex, backgroundImage: r.url ? `url("${r.url}")` : undefined }}
                />
                <div className="space-y-1 p-2">
                  <div className="truncate text-sm font-semibold" title={r.name}>{r.name}</div>
                  <div className="truncate text-xs text-muted-foreground">{r.brand || "Fabricante não informado"}</div>
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>{CATEGORIES.find((c) => c.value === r.category)?.label ?? r.category} · {GRAIN.find((g) => g.value === r.grain_direction)?.label}</span>
                    <span className="flex">
                    <Button variant="ghost" size="icon" className="size-7" aria-label={`Editar ${r.name}`}
                      onClick={() => { setEditing(r); setFile(null); setForm({ name: r.name, brand: r.brand ?? "", category: r.category, color_hex: r.color_hex, grain_direction: r.grain_direction }); }}>
                      <Pencil className="size-3.5" />
                    </Button>
                    <Button variant="ghost" size="icon" className="size-7" aria-label={`Excluir ${r.name}`} disabled={remove.isPending}
                      onClick={() => confirm(`Excluir a textura "${r.name}"?`) && remove.mutate(r)}>
                      <Trash2 className="size-3.5" />
                    </Button>
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
          </section>
          ))}
        </section>
        <aside className="space-y-3 rounded-md border border-border bg-card p-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold"><Palette className="size-4" /> {editing ? "Editar textura" : "Nova textura"}</h2>
          <div className="space-y-1"><Label>Nome do material</Label><Input value={form.name} onChange={set("name")} placeholder="Ex.: Carvalho Natural" maxLength={200} /></div>
          <div className="space-y-1"><Label>Fabricante</Label><Input value={form.brand} onChange={set("brand")} placeholder="Ex.: Guararapes" maxLength={120} /></div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1"><Label>Categoria</Label>
              <select className={selectCls} value={form.category} onChange={set("category")}>{CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></div>
            <div className="space-y-1"><Label>Veio</Label>
              <select className={selectCls} value={form.grain_direction} onChange={set("grain_direction")}>{GRAIN.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}</select></div>
          </div>
          <div className="space-y-1"><Label>Cor base</Label>
            <div className="flex gap-2"><input type="color" value={form.color_hex} onChange={set("color_hex")} className="h-9 w-12 rounded border border-input bg-background" /><Input value={form.color_hex} onChange={set("color_hex")} className="num" /></div></div>
          <div className="space-y-1"><Label>Imagem da textura (até 5 MB)</Label>
            <Input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></div>
          <Button className="w-full" onClick={() => save.mutate()} disabled={save.isPending}><Upload className="size-4" /> {save.isPending ? "Salvando…" : editing ? "Salvar alterações" : "Cadastrar textura"}</Button>
          {editing && <Button variant="outline" className="w-full" onClick={resetForm}>Cancelar edição</Button>}
          <div className="space-y-2 border-t border-border pt-3">
            <h3 className="text-sm font-semibold">Materiais do projeto aberto</h3>
            <p className="text-xs text-muted-foreground">Materiais importados são associados automaticamente quando a correspondência é única. Clique para cadastrar uma nova textura.</p>
            {!projectMaterials.length && <p className="text-xs text-muted-foreground">Nenhuma peça carregada.</p>}
            <ul className="space-y-1">{projectMaterials.map((m) => (
              <li key={m.name}><button type="button" onClick={() => setForm((f) => ({ ...f, name: m.name }))}
                className="flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left text-xs hover:bg-secondary">
                <span className="truncate">{m.name}</span>
                <span className="flex shrink-0 items-center gap-1 text-muted-foreground">
                  <FolderOpen className="size-3" /> {TEXTURE_FOLDERS.find((f) => f.id === m.folder)?.label}
                </span>
                {m.has ? <span className="flex shrink-0 items-center gap-1 text-nestor-green"><Check className="size-3" /> com textura</span> : <span className="shrink-0 text-muted-foreground">{m.match.status === "ambiguous" ? "associação ambígua" : m.match.texture ? "sem imagem" : "sem textura"}</span>}
              </button></li>))}</ul>
            {unmatchedMaterials.length > 0 && data.some((texture) => texture.texture_path) && (
              <div className="space-y-2 border-t border-border pt-3">
                <p className="text-xs font-semibold">Associar a uma textura existente</p>
                <select className={selectCls} aria-label="Material importado sem textura" value={linkImported} onChange={(e) => setLinkImported(e.target.value)}>
                  <option value="">Material importado</option>
                  {unmatchedMaterials.map((m) => <option key={m.name} value={m.name}>{m.name}</option>)}
                </select>
                <select className={selectCls} aria-label="Textura cadastrada para associação" value={linkTextureId} onChange={(e) => setLinkTextureId(e.target.value)}>
                  <option value="">Textura existente</option>
                  {data.filter((texture) => texture.texture_path).map((texture) => <option key={texture.id} value={texture.id}>{texture.name}</option>)}
                </select>
                <Button size="sm" className="w-full" disabled={!linkImported || !linkTextureId || link.isPending} onClick={() => link.mutate()}>
                  {link.isPending ? "Associando…" : "Associar material à textura"}
                </Button>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
