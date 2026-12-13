export const TECHNICAL_TITLE_FIELDS = [
  { key: "project", label: "Projeto", limit: 50 },
  { key: "revision", label: "Revisão", limit: 12 },
  { key: "client", label: "Cliente", limit: 70 },
  { key: "environment", label: "Ambiente", limit: 36 },
  { key: "projectDate", label: "Data Projeto", limit: 10, date: true },
  { key: "approvalDate", label: "Data Aprovação", limit: 10, date: true },
  { key: "notes", label: "Observação", limit: 120 },
  { key: "responsible", label: "Responsável", limit: 45 },
] as const;

type TitleKey = (typeof TECHNICAL_TITLE_FIELDS)[number]["key"];
export type TechnicalTitleFields = Record<TitleKey, string> & { brand: string };

export const EMPTY_TECHNICAL_TITLE: TechnicalTitleFields = {
  brand: "Nestor Corte Pro",
  project: "",
  revision: "R01",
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

export function TechnicalTitleBlock({ fields, logo, info }: {
  fields: TechnicalTitleFields; logo?: string | undefined; info: TechnicalSheetInfo;
}) {
  return (
    <footer className="td-title-block" aria-label="Carimbo da prancha">
      {logo ? <img className="td-title-logo" alt="Marca do projeto" src={logo} />
        : <strong className="td-title-brand">{fields.brand.trim()}</strong>}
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
        <span>mm · Sem escala</span>
        <span>Prancha {info.number}/{info.total}</span>
      </div>
    </footer>
  );
}
