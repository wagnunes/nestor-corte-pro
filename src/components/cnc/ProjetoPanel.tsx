import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useCnc } from "@/lib/cnc/store";
import type { Project } from "@/lib/cnc/types";

export function ProjetoPanel() {
  const { project, setProject } = useCnc();
  const [draft, setDraft] = useState<Project>(project);

  // Sincroniza o formulário quando o projeto muda fora deste painel
  // (ex.: importação de arquivo que preenche nome do projeto e cliente).
  useEffect(() => {
    setDraft(project);
  }, [project]);

  const save = () => {
    setProject(draft);
    toast.success("Parâmetros do projeto atualizados. Reprocesse o nesting.");
  };

  return (
    <section className="panel p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="tech-label">Projeto</h2>
        <button
          onClick={save}
          className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          Salvar parâmetros
        </button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nome do projeto" value={draft.name} onChange={(v) => setDraft({ ...draft, name: v })} />
        <Field label="Cliente" value={draft.client} onChange={(v) => setDraft({ ...draft, client: v })} />
        <Field label="Projeto (ref.)" value={draft.projectRef} onChange={(v) => setDraft({ ...draft, projectRef: v })} />
        <Field
          label="Responsável"
          value={draft.responsible}
          onChange={(v) => setDraft({ ...draft, responsible: v })}
        />
        <Field label="Data" type="date" value={draft.date} onChange={(v) => setDraft({ ...draft, date: v })} />
      </div>
      <label className="mt-3 block">
        <span className="tech-label">Observações</span>
        <textarea
          value={draft.notes}
          onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
          rows={3}
          className="mt-1 w-full rounded border border-input bg-card px-2 py-1.5 text-sm outline-none focus:border-ring"
        />
      </label>
    </section>
  );
}

export function Field({
  label,
  value,
  onChange,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
}) {
  return (
    <label className="block">
      <span className="tech-label">{label}</span>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded border border-input bg-card px-2 py-1.5 text-sm outline-none focus:border-ring"
      />
    </label>
  );
}

export function NumField({
  label,
  value,
  onChange,
  step = "0.01",
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  step?: string;
}) {
  return (
    <label className="block">
      <span className="tech-label">{label}</span>
      <input
        type="number"
        step={step}
        value={Number.isFinite(value) ? value : ""}
        onChange={(e) => onChange(Number(e.target.value))}
        className="num mt-1 w-full rounded border border-input bg-card px-2 py-1.5 text-sm outline-none focus:border-ring"
      />
    </label>
  );
}
