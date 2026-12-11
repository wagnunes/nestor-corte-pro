export const TECHNICAL_TITLE_FIELDS = [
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

export function TechnicalTitleBlock({ fields, logo }: { fields: TechnicalTitleFields; logo?: string | undefined }) {
  return (
    <footer className="td-title-block" aria-label="Carimbo da prancha">
      {logo ? <img className="td-title-logo" alt="Marca do projeto" src={logo} />
        : <strong className="td-title-brand">{fields.brand.trim()}</strong>}
      <dl className="td-title-fields">
        {TECHNICAL_TITLE_FIELDS.map((field) => (
          <div className={`td-title-field td-title-${field.key}`} key={field.key}>
            <dt>{field.label}</dt>
            <dd>{"date" in field ? printedDate(fields[field.key]) : fields[field.key].trim() || "Não Informado"}</dd>
          </div>
        ))}
      </dl>
    </footer>
  );
}
