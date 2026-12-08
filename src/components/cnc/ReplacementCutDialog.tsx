import { useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { CopyPlus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { partialReplacementGrainGroups } from "@/lib/cnc/replacement-cut";
import { useCnc } from "@/lib/cnc/store";
import { OPERATOR_PLAN_CODE } from "@/lib/operator-plan";
import { useAccount } from "@/lib/use-account";

export function ReplacementCutDialog() {
  const { pieces, createReplacement, loadFromCloud, dirty } = useCnc();
  const { data: account } = useAccount();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const [selection, setSelection] = useState(new Map<string, number>());
  const [saved, setSaved] = useState<{ id: string; name: string } | null>(null);
  const [action, setAction] = useState<"save" | "generate" | null>(null);
  const busy = useRef(false);
  const term = filter.trim().toLocaleLowerCase("pt-BR");
  const filtered = pieces.filter((piece) =>
    [piece.code, piece.name, piece.material].some((value) => value.toLocaleLowerCase("pt-BR").includes(term)));
  const selectedPieces = pieces.filter((piece) => selection.has(piece.id));
  const partialGrain = open && partialReplacementGrainGroups(pieces, selection).length > 0;

  function updateQuantity(id: string, quantity: number | null) {
    setSelection((previous) => {
      const next = new Map(previous);
      if (quantity === null) next.delete(id);
      else next.set(id, quantity);
      return next;
    });
  }

  async function create() {
    if (!selection.size || busy.current) return;
    busy.current = true;
    setAction("save");
    try {
      const replacement = await createReplacement(selection);
      setSaved(replacement);
      void queryClient.invalidateQueries({ queryKey: ["projects"] });
      toast.success("Projeto de reposição criado.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao criar reposição.");
    } finally {
      busy.current = false;
      setAction(null);
    }
  }

  async function openAndGenerate() {
    if (!saved || busy.current) return;
    if (dirty && !window.confirm("O projeto aberto tem alterações não salvas. Abrir a reposição mesmo assim?")) return;
    busy.current = true;
    setAction("generate");
    try {
      await loadFromCloud(saved.id, { generateReplacement: true });
      setOpen(false);
      await navigate({ to: "/nesting" });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao gerar o plano da reposição.");
    } finally {
      busy.current = false;
      setAction(null);
    }
  }

  if (!account || (!account.isPlatformAdmin && account.subscription?.plan?.code === OPERATOR_PLAN_CODE)) return null;

  return (
    <>
      <Button size="sm" variant="outline" disabled={!pieces.length} onClick={() => {
        setFilter("");
        setSelection(new Map());
        setSaved(null);
        setOpen(true);
      }}>
        <CopyPlus /> Recorte de reposição
      </Button>
      <Dialog open={open} onOpenChange={(next) => { if (!busy.current) setOpen(next); }}>
        <DialogContent className="flex max-h-[calc(100dvh-1rem)] max-w-xl flex-col overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Recorte de reposição</DialogTitle>
            <DialogDescription>
              Selecione as peças e as quantidades a refazer. O Nestor cria um projeto separado com os códigos e as usinagens originais.
            </DialogDescription>
          </DialogHeader>
          {saved ? (
            <div className="space-y-3">
              <p className="text-sm"><strong>{saved.name}</strong> está disponível em Projetos.</p>
              <p className="text-sm text-muted-foreground">
                Ao abrir e gerar, o Nestor usa primeiro as sobras compatíveis do estoque. Salve o plano para reservar as sobras usadas.
              </p>
              <div className="flex justify-end gap-2">
                <Button variant="outline" disabled={!!action} onClick={() => setOpen(false)}>Fechar</Button>
                <Button disabled={!!action} onClick={openAndGenerate}>
                  {action === "generate" ? "Gerando plano…" : "Abrir e gerar plano"}
                </Button>
              </div>
            </div>
          ) : (
            <form className="flex min-h-0 flex-col gap-3" onSubmit={(event) => { event.preventDefault(); void create(); }}>
              <Input value={filter} onChange={(event) => setFilter(event.target.value)} disabled={!!action}
                className="shrink-0" aria-label="Buscar peças para reposição" placeholder="Buscar por código, nome ou material" />
              <div className="min-h-0 space-y-3 overflow-y-auto">
                <div className={`${selectedPieces.length ? "max-h-40" : "max-h-72"} divide-y divide-border overflow-y-auto rounded border border-border`}>
                  {!filtered.length && <p className="p-3 text-sm text-muted-foreground">Nenhuma peça encontrada.</p>}
                  {filtered.map((piece) => (
                    <label className="flex cursor-pointer items-center gap-3 p-2" key={piece.id}>
                      <input type="checkbox" aria-label={`Repor peça ${piece.code}`} disabled={!!action}
                        checked={selection.has(piece.id)}
                        onChange={(event) => updateQuantity(piece.id, event.target.checked ? 1 : null)} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm"><strong>{piece.code}</strong> · {piece.name}</span>
                        <span className="block text-xs text-muted-foreground">{piece.material} · {piece.thickness ?? "—"} mm</span>
                      </span>
                    </label>
                  ))}
                </div>
                {selectedPieces.length > 0 && (
                  <section aria-label="Peças selecionadas para reposição">
                    <h3 className="mb-2 text-sm font-medium">Peças selecionadas</h3>
                    <ul className="divide-y divide-border rounded border border-border">
                      {selectedPieces.map((piece) => (
                        <li className="flex items-center gap-2 p-2" key={piece.id}>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm"><strong>{piece.code}</strong> · {piece.name}</p>
                            <p className="text-xs text-muted-foreground">{piece.material} · {piece.thickness ?? "—"} mm</p>
                          </div>
                          <Input type="number" min={1} max={piece.quantity} step={1} required aria-label={`Quantidade de ${piece.code}`}
                            className="w-16 shrink-0 sm:w-20" disabled={!!action} value={selection.get(piece.id) || ""}
                            onChange={(event) => updateQuantity(piece.id, Number(event.target.value))} />
                          <Button type="button" size="icon" variant="ghost" disabled={!!action}
                            className="shrink-0" aria-label={`Remover peça ${piece.code}`} onClick={() => updateQuantity(piece.id, null)}>
                            <X />
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                {partialGrain && <p className="text-sm text-warning">
                  A seleção inclui parte de um grupo de veio. A direção será preservada. Para manter o alinhamento entre as peças, selecione o grupo inteiro.
                </p>}
              </div>
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-muted-foreground" aria-live="polite">{selection.size} tipo(s) de peça selecionado(s)</p>
                <Button type="submit" disabled={!selection.size || !!action}>
                  {action === "save" ? "Criando reposição…" : "Criar projeto de reposição"}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
