const TECHNICAL_TITLE_FIELDS = [
  { key: "project", label: "Projeto" },
  { key: "revision", label: "Revisão" },
  { key: "client", label: "Cliente" },
  { key: "environment", label: "Ambiente" },
  { key: "projectDate", label: "Data do projeto", date: true },
  { key: "approvalDate", label: "Data de aprovação", date: true },
  { key: "notes", label: "Observação" },
  { key: "responsible", label: "Responsável" },
] as const;

type TitleKey = (typeof TECHNICAL_TITLE_FIELDS)[number]["key"];
export type TechnicalTitleFields = Record<TitleKey, string> & { brand: string };

export const EMPTY_TECHNICAL_TITLE: TechnicalTitleFields = {
  brand: "Nestor Corte Pro",
  project: "",
  revision: "",
  client: "",
  environment: "",
  projectDate: "",
  approvalDate: "",
  notes: "",
  responsible: "",
};

function printedDate(value: string) {
  if (!value) return "_____/_____/_____";
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
}

export type TechnicalSheetInfo = { number: number; total: number; subject: string };

export function TechnicalSheetHeader({ title, info }: { title: string; info: TechnicalSheetInfo }) {
  return (
    <header className="td-sheet-heading">
      <div>
        <p>{info.subject}</p>
        <h2>{title}</h2>
      </div>
      <span aria-label={`Prancha ${info.number} de ${info.total}`}>{info.number} / {info.total}</span>
    </header>
  );
}

export function TechnicalTitleBlock({ fields, info, scale }: {
  fields: TechnicalTitleFields; info: TechnicalSheetInfo; scale?: number | undefined;
}) {
  return (
    <footer className="td-title-block" aria-label="Carimbo da prancha">
      <strong className="td-title-brand">{fields.brand}</strong>
      <dl className="td-title-fields">
        {TECHNICAL_TITLE_FIELDS.filter(({ key }) => key !== "project" && key !== "revision").map((field) => (
          <div className={`td-title-field td-title-${field.key}`} key={field.key}>
            <dt>{field.label}</dt>
            <dd>{"date" in field ? printedDate(fields[field.key]) : fields[field.key].trim() || "Não Informado"}</dd>
          </div>
        ))}
      </dl>
      <div className="td-title-revision">
        <span title={fields.project}>Projeto {fields.project.trim() || "—"}</span>
        <span title={info.subject}>{info.subject}</span>
        <span>Rev. {fields.revision.trim() || "—"}</span>
        <span>mm · {scale ? `1:${scale}` : "Sem escala"}</span>
        <span>Prancha {info.number}/{info.total}</span>
      </div>
    </footer>
  );
}
