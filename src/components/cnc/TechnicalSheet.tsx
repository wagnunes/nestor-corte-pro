import { formatMillimeters, formatTechnicalPosition, type TechnicalPage } from "@/lib/cnc/technical-detailing";
import { TechnicalDrawing } from "./TechnicalDrawing";
import { TechnicalSheetHeader, TechnicalTitleBlock, type TechnicalTitleFields, type TechnicalSheetInfo } from "./TechnicalTitleBlock";

export const TECHNICAL_PAGE_TITLES = {
  overview: "Vista geral do mobiliário",
  views: "Vistas e cotas do módulo",
  panels: "Identificação das peças",
  features: "Furos, dobradiças e usinagens",
};

const FEATURE_LABELS = { hole: "Furo", hinge: "Dobradiça", machining: "Usinagem" };

export type AssemblyInstructions = { start: string; steps: string; notes: string };

export function TechnicalSheet({ page, fields, logo, info, instructions }: {
  page: Extract<TechnicalPage, { kind: "panels" | "features" }>;
  fields: TechnicalTitleFields;
  logo?: string | undefined;
  info: TechnicalSheetInfo;
  instructions?: AssemblyInstructions | undefined;
}) {
  const panels = page.module.panels;
  const hingeCount = page.module.features.filter(({ feature }) => feature.kind === "hinge").length;
  const firstPiecePage = page.kind === "panels" && page.rows[0] === panels[0];
  const steps = instructions?.steps.split("\n").map((line) => line.trim()).filter(Boolean) ?? [];
  const detail = page.kind === "features" ? page.rows.find((row) =>
    row.panelReference && panels.filter((panel) => panel.reference === row.panelReference).length === 1) : undefined;
  const detailPanel = detail && panels.find((panel) => panel.reference === detail.panelReference);
  return (
    <article className="td-sheet">
      <div className="td-sheet-content">
        <TechnicalSheetHeader title={TECHNICAL_PAGE_TITLES[page.kind]} info={info} />
        {page.kind === "panels" && (
          <div className="td-schedule">
            <div>
              <TechnicalDrawing panels={panels} view="iso" identified={page.rows} explode />
              <p>X/Y/Z são medidos a partir dos extremos mínimos do módulo nos eixos do projeto.</p>
            </div>
            <table>
              <thead><tr><th scope="col">Código da etiqueta</th><th scope="col">Peça e material</th><th scope="col">Dimensões (mm)</th><th scope="col">Posição X/Y/Z (mm)</th></tr></thead>
              <tbody>
                {page.rows.map(({ reference, part, dimensions, min }, index) => (
                  <tr key={index}>
                    <th scope="row">{reference}</th>
                    <td>{part.description || part.name}
                      <small>{part.materialName || part.material}{part.shapeIssue ? " · Contorno a conferir" : ""}</small>
                    </td>
                    <td className="td-numbers">{dimensions.map(formatMillimeters).join(" × ")}</td>
                    <td className="td-numbers">{formatTechnicalPosition(min, page.module.origin)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {firstPiecePage && (
          <div className="td-schedule td-assembly-instructions">
            <div>
              <h3>Montagem · {page.module.code}</h3>
              <p><strong>Ponto de partida</strong> {instructions?.start.trim() || "A definir pelo projetista."}</p>
              {instructions?.notes.trim() && <p><strong>Observações</strong> {instructions.notes.trim()}</p>}
              <p>{hingeCount > 0
                ? `${hingeCount} registro(s) de dobradiça reconhecido(s). Veja a posição na prancha de operações.`
                : "Dobradiças a conferir com o projeto."}</p>
              <p>Conferir fixações, folgas e demais ferragens antes da montagem.</p>
            </div>
            <div>
              <h3>Sequência de montagem</h3>
              {steps.length ? <ol>{steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
                : <p>A definir pelo projetista.</p>}
            </div>
          </div>
        )}
        {page.kind === "features" && (
          <div className="td-schedule">
            <div>
              <TechnicalDrawing panels={panels} view="iso" callouts={page.rows.map(({ reference, feature }) => ({
                reference, position: feature.position, lines: feature.lines,
              }))} />
              <h3>Localização das operações</h3>
              <p>Os códigos da coluna Peça correspondem às etiquetas. Operações sem vínculo confirmado estão marcadas com —.</p>
              <p>Centros medidos a partir da origem do módulo. Modelos e quantidades de ferragens a conferir com o projeto.</p>
              {detail && detailPanel && <TechnicalDrawing panels={[detailPanel]} view="iso"
                focus={{ position: detail.feature.position, radius: Math.max(18, detail.feature.span) }}
                callouts={[{ reference: detail.reference, position: detail.feature.position, lines: detail.feature.lines }]} />}
            </div>
            <table>
              <thead><tr><th scope="col">Ref.</th><th scope="col">Operação</th><th scope="col">Peça</th><th scope="col">Centro X/Y/Z (mm)</th></tr></thead>
              <tbody>
                {page.rows.map(({ reference, panelReference, feature }) => (
                  <tr key={reference}>
                    <th scope="row">{reference}</th>
                    <td>{FEATURE_LABELS[feature.kind]}
                      <small>{feature.label}{feature.code ? ` · cód. ${feature.code}` : ""}{feature.depth !== undefined ? ` · prof. ${formatMillimeters(feature.depth)}` : ""}</small>
                    </td>
                    <td className="td-numbers">{panelReference ?? "—"}</td>
                    <td className="td-numbers">{formatTechnicalPosition(feature.position, page.module.origin)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <TechnicalTitleBlock fields={fields} logo={logo} info={info} />
    </article>
  );
}
