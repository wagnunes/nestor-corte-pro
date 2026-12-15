import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CloudUpload, FolderOpen, LogOut, FilePlus2, Trash2, UserCircle, Search, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useCnc } from "@/lib/cnc/store";
import { deleteProject, listProjects } from "@/lib/projects.functions";
import { filterProjectsBySearch } from "@/lib/project-search";
import { logEvent } from "@/lib/saas.functions";
import { useAccount } from "@/lib/use-account";
import { OPERATOR_PLAN_CODE } from "@/lib/operator-plan";
import { supabase } from "@/integrations/supabase/client";

export function CloudProjects() {
  const { dirty, currentProjectId, saveToCloud, loadFromCloud, newProject } = useCnc();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const list = useServerFn(listProjects);
  const del = useServerFn(deleteProject);
  const audit = useServerFn(logEvent);
  const account = useAccount();
  const isOperator=account.data?.subscription?.plan?.code===OPERATOR_PLAN_CODE&&!account.data?.isPlatformAdmin;
  // Não mostrar ações destrutivas enquanto a permissão da conta carrega.
  const canWrite=!!account.data&&!isOperator;
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => list(), enabled: open });
  const visible = filterProjectsBySearch(projects.data ?? [], query);

  async function save() {
    setSaving(true);
    try {
      await saveToCloud();
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      await queryClient.invalidateQueries({ queryKey: ["offcuts"] });
      toast.success("Projeto salvo na nuvem.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao salvar");
    } finally {
      setSaving(false);
    }
  }

  async function openProject(id: string) {
    if (dirty && !confirm("Há alterações não salvas. Abrir outro projeto mesmo assim?")) return;
    try {
      await loadFromCloud(id);
      setOpen(false);
      toast.success("Projeto aberto.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao abrir");
    }
  }

  async function remove(id: string, name: string) {
    if (!confirm(`Excluir o projeto "${name}"? Esta ação não pode ser desfeita.`)) return;
    try {
      await del({ data: { id } });
      if (id === currentProjectId) newProject();
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao excluir");
    }
  }

  async function signOut() {
    try { await audit({ data: { action: "logout" } }); } catch { /* sem bloqueio */ }
    await queryClient.cancelQueries();
    queryClient.clear();
    newProject();
    await supabase.auth.signOut();
    await navigate({ to: "/auth", replace: true });
  }

  return (
    <>
      <span className={dirty ? "rounded border border-warning/40 bg-warning/10 px-2 py-1 font-medium text-warning" : "rounded border border-border px-2 py-1 text-muted-foreground"}>
        {dirty ? "NÃO SALVO" : currentProjectId ? "SALVO" : "LOCAL"}
      </span>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}><FolderOpen /> Projetos</Button>
      {canWrite&&<Button size="sm" onClick={save} disabled={saving}><CloudUpload /> {saving ? "Salvando…" : "Salvar"}</Button>}
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="outline" size="sm" aria-label="Conta" className="size-8 px-0"><UserCircle /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem asChild><Link to="/conta">Minha conta</Link></DropdownMenuItem>
          {account.data?.modules["company"]!==false&&<DropdownMenuItem asChild><Link to="/empresa">Minha empresa</Link></DropdownMenuItem>}
          <DropdownMenuItem asChild><Link to="/assinatura">Minha assinatura</Link></DropdownMenuItem>
          {account.data?.isPlatformAdmin && <DropdownMenuItem asChild><Link to="/plataforma">Painel da Plataforma</Link></DropdownMenuItem>}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={signOut}><LogOut /> Sair</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (next) setQuery(""); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Projetos salvos</DialogTitle></DialogHeader>
          {canWrite&&<Button variant="outline" size="sm" className="self-start" onClick={() => { if (!dirty || confirm("Descartar alterações não salvas?")) { newProject(); setOpen(false); } }}><FilePlus2 /> Novo projeto</Button>}
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por nome ou cliente"
              aria-label="Buscar projetos"
              className="pl-9 pr-9"
            />
            {query&&<Button variant="ghost" size="sm" className="absolute right-1 top-1/2 size-7 -translate-y-1/2 px-0" aria-label="Limpar busca" onClick={() => setQuery("")}><X /></Button>}
          </div>
          <div className="max-h-96 space-y-1 overflow-y-auto">
            {projects.isLoading && <p className="text-sm text-muted-foreground">Carregando…</p>}
            {projects.error && <p className="text-sm text-destructive">Não foi possível carregar os projetos.</p>}
            {projects.data?.length === 0 && <p className="text-sm text-muted-foreground">Nenhum projeto salvo ainda.</p>}
            {projects.data && projects.data.length > 0 && visible.length === 0 && (
              <p className="text-sm text-muted-foreground">Nenhum projeto encontrado para “{query}”.</p>
            )}
            {visible.map((p) => (
              <div key={p.id} className="flex items-center gap-2 rounded border border-border p-2 text-sm">
                <button className="min-w-0 flex-1 text-left" onClick={() => openProject(p.id)}>
                  <p className="truncate font-medium text-foreground">{p.name}{p.id === currentProjectId && " (aberto)"}</p>
                  <p className="tech-label">{p.client ?? "NÃO INFORMADO"} · {new Date(p.updated_at).toLocaleString("pt-BR")}</p>
                </button>
                {canWrite&&<Button variant="ghost" size="sm" className="size-8 px-0" aria-label="Excluir" onClick={() => remove(p.id, p.name)}><Trash2 /></Button>}
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
