import { useAccount } from "@/lib/use-account";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { FileCode, Plus, Save, Trash2, Upload, X } from "lucide-react";
import { z } from "zod";
import { PageHeader } from "@/components/cnc/AppShell";
import { supabase } from "@/integrations/supabase/client";
import { ensureBrandProfiles, fetchMachineBrands, LOGO_BUCKET, type MachineBrand } from "@/lib/cnc/machine-brands";
import { loadProfiles, saveProfiles } from "@/lib/cnc/cnc/profiles";
import { parseVectricPp } from "@/lib/cnc/cnc/vectric-pp";

export const Route = createFileRoute("/_authenticated/maquinas")({
  head: () => ({
    meta: [
      { title: "Marcas e perfis de máquina — Nestor" },
      { name: "description", content: "Cadastre marcas de máquina CNC com logo e perfis permanentes." },
      { property: "og:title", content: "Marcas e perfis de máquina — Nestor" },
      { property: "og:description", content: "Cadastre marcas de máquina CNC com logo e perfis permanentes." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: MaquinasPage,
});

const nameSchema = z.string().trim().min(1, "Informe o nome").max(100, "Máximo 100 caracteres");

function syncLocalProfiles(list: MachineBrand[]) {
  saveProfiles(ensureBrandProfiles(loadProfiles(), list));
}

function MaquinasPage() {
  const { data: acc, refetch: refetchAcc } = useAccount();
  const atLimit = !!acc && acc.machineLimit !== null && acc.machineCount >= acc.machineLimit;
  const [brands, setBrands] = useState<MachineBrand[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<MachineBrand | null>(null);
  const [name, setName] = useState("");
  const [profilesText, setProfilesText] = useState<string[]>([]);
  const [newProfile, setNewProfile] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [postFile, setPostFile] = useState<File | null>(null);
  const [removePost, setRemovePost] = useState(false);
  const [saving, setSaving] = useState(false);

  const reload = async () => {
    try {
      const list = await fetchMachineBrands();
      setBrands(list);
      void refetchAcc();
      syncLocalProfiles(list);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao carregar marcas.");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void reload(); }, []);

  const reset = () => { setEditing(null); setName(""); setProfilesText([]); setNewProfile(""); setFile(null); setPostFile(null); setRemovePost(false); };
  const startEdit = (b: MachineBrand) => { setEditing(b); setName(b.name); setProfilesText(b.profile_names); setNewProfile(""); setFile(null); setPostFile(null); setRemovePost(false); };

  const addProfile = () => {
    const r = nameSchema.safeParse(newProfile);
    if (!r.success) { toast.error(r.error.issues[0]?.message ?? "Nome inválido"); return; }
    if (profilesText.includes(r.data)) { toast.error("Perfil já listado."); return; }
    setProfilesText([...profilesText, r.data]);
    setNewProfile("");
  };

  const submit = async () => {
    const r = nameSchema.safeParse(name);
    if (!r.success) { toast.error(r.error.issues[0]?.message ?? "Nome inválido"); return; }
    if (file && (!file.type.startsWith("image/") || file.size > 2 * 1024 * 1024)) { toast.error("Logo deve ser uma imagem de até 2 MB."); return; }
    if (postFile && postFile.size > 512 * 1024) { toast.error("Pós-processador deve ter até 512 KB."); return; }
    setSaving(true);
    try {
      let post_name = editing?.post_name ?? null;
      let post_source = editing?.post_source ?? null;
      if (postFile) {
        const text = await postFile.text();
        const parsed = parseVectricPp(text); // lança erro se o .pp for inválido
        post_name = parsed.name;
        post_source = text;
      } else if (removePost) {
        post_name = null;
        post_source = null;
      }
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) throw new Error("Sessão expirada.");
      let logo_path = editing?.logo_path ?? null;
      if (file) {
        const ext = file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "png";
        logo_path = `${u.user.id}/${crypto.randomUUID()}.${ext}`;
        const up = await supabase.storage.from(LOGO_BUCKET).upload(logo_path, file, { contentType: file.type });
        if (up.error) throw up.error;
      }
      const row = { name: r.data, logo_path, profile_names: profilesText, post_name, post_source };
      const { error } = editing
        ? await supabase.from("machine_brands").update(row).eq("id", editing.id)
        : await supabase.from("machine_brands").insert({ ...row, user_id: u.user.id });
      if (error) throw error.code === "23505" ? new Error("Já existe uma marca com esse nome.") : error;
      if (file && editing?.logo_path) await supabase.storage.from(LOGO_BUCKET).remove([editing.logo_path]);
      toast.success(`Marca "${r.data}" salva. Os perfis já aparecem em Configurações CNC.`);
      reset();
      await reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao salvar a marca.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (b: MachineBrand) => {
    if (!window.confirm(`Excluir a marca "${b.name}"? Os perfis dela deixam de ser permanentes, mas as configurações salvas continuam.`)) return;
    const { error } = await supabase.from("machine_brands").delete().eq("id", b.id);
    if (error) { toast.error(error.message); return; }
    if (b.logo_path) await supabase.storage.from(LOGO_BUCKET).remove([b.logo_path]);
    saveProfiles(loadProfiles().map((p) => (p.brandId === b.id ? (({ brandId: _b, ...rest }) => ({ ...rest, builtin: false }))(p) : p)));
    if (editing?.id === b.id) reset();
    toast.success("Marca excluída.");
    await reload();
  };

  return (
    <div className="machines-page space-y-4">
      <PageHeader title="Marcas e perfis de máquina" description="Perfis permanentes ficam disponíveis mesmo sem configuração salva." />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_1fr]">
        <div className="space-y-3 rounded border border-border bg-card p-4">
          <p className="tech-label">{editing ? "Editar marca" : "Nova marca"}</p>
          {acc && <p className={atLimit ? "rounded bg-warning/10 px-2 py-1 text-xs text-warning" : "text-xs text-muted-foreground"}>Máquinas cadastradas: {acc.machineCount}{acc.machineLimit !== null ? ` de ${acc.machineLimit}` : " (ilimitado)"}{atLimit && !editing ? " — limite atingido. Entre em contato para ampliar." : ""}</p>}
          <label className="block text-sm">Nome da marca
            <input className="mt-1 w-full rounded border border-input bg-background px-2 py-1.5 text-sm" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: BIESSE" />
          </label>
          <label className="block text-sm">Logo (imagem até 2 MB)
            <span className="mt-1 flex items-center gap-2 rounded border border-dashed border-input px-2 py-2 text-xs text-muted-foreground">
              <Upload className="size-4" />
              <input type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-xs" />
            </span>
          </label>
          <label className="block text-sm">Pós-processador (.pp, opcional)
            <span className="mt-1 flex items-center gap-2 rounded border border-dashed border-input px-2 py-2 text-xs text-muted-foreground">
              <FileCode className="size-4" />
              <input type="file" accept=".pp" onChange={(e) => { setPostFile(e.target.files?.[0] ?? null); setRemovePost(false); }} className="text-xs" />
            </span>
          </label>
          {editing?.post_name && !postFile && !removePost && (
            <p className="flex items-center justify-between rounded bg-secondary/40 px-2 py-1 text-xs">
              <span>Pós atual: <strong>{editing.post_name}</strong></span>
              <button type="button" onClick={() => setRemovePost(true)} className="text-destructive" aria-label="Remover pós-processador"><X className="size-3.5" /></button>
            </p>
          )}
          {removePost && !postFile && (
            <p className="flex items-center justify-between rounded bg-destructive/10 px-2 py-1 text-xs text-destructive">
              <span>O pós-processador será removido ao salvar.</span>
              <button type="button" onClick={() => setRemovePost(false)} className="underline">Desfazer</button>
            </p>
          )}
          <div className="space-y-2 text-sm">
            <p>Perfis permanentes</p>
            <div className="flex gap-2">
              <input className="min-w-0 flex-1 rounded border border-input bg-background px-2 py-1.5 text-sm" maxLength={100} value={newProfile} onChange={(e) => setNewProfile(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addProfile())} placeholder="Ex.: BIESSE MDF 15mm" />
              <button type="button" onClick={addProfile} className="rounded border border-border px-2" aria-label="Adicionar perfil"><Plus className="size-4" /></button>
            </div>
            {profilesText.length === 0 && <p className="text-xs text-muted-foreground">Sem perfis listados, um perfil com o nome da marca é criado.</p>}
            <ul className="space-y-1">
              {profilesText.map((p) => (
                <li key={p} className="flex items-center justify-between rounded bg-secondary/40 px-2 py-1 text-xs">
                  {p}
                  <button type="button" onClick={() => setProfilesText(profilesText.filter((x) => x !== p))} aria-label={`Remover ${p}`}><X className="size-3.5" /></button>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex gap-2">
            <button type="button" disabled={saving || (atLimit && !editing)} onClick={submit} className="flex items-center gap-1.5 rounded bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground disabled:opacity-50">
              <Save className="size-4" /> {saving ? "Salvando…" : "Salvar marca"}
            </button>
            {editing && <button type="button" onClick={reset} className="rounded border border-border px-3 py-1.5 text-sm">Cancelar</button>}
          </div>
        </div>

        <div className="grid content-start gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {loading && <p className="text-sm text-muted-foreground">Carregando…</p>}
          {!loading && brands.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma marca cadastrada. Raizen, Mach Duo e Etools continuam disponíveis como perfis fixos.</p>}
          {brands.map((b) => (
            <div key={b.id} className="flex flex-col gap-2 rounded border border-border bg-card p-3">
              <div className="flex h-20 items-center justify-center border-b border-border pb-2">
                {b.logoUrl ? <img src={b.logoUrl} alt={`Logo ${b.name}`} className="max-h-full max-w-full object-contain" /> : <span className="text-xs text-muted-foreground">Sem logo</span>}
              </div>
              <p className="font-semibold">{b.name}</p>
              <p className="text-xs text-muted-foreground">
                {b.post_name ? <>Pós: <strong className="text-foreground">{b.post_name}</strong></> : "Sem pós-processador"}
              </p>
              <ul className="text-xs text-muted-foreground">
                {(b.profile_names.length ? b.profile_names : [b.name]).map((p) => <li key={p}>• {p}</li>)}
              </ul>
              <div className="mt-auto flex gap-2">
                <button type="button" onClick={() => startEdit(b)} className="rounded border border-border px-2 py-1 text-xs">Editar</button>
                <button type="button" onClick={() => remove(b)} className="flex items-center gap-1 rounded border border-destructive/40 px-2 py-1 text-xs text-destructive"><Trash2 className="size-3.5" /> Excluir</button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
