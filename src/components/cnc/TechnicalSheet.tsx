import { formatMillimeters, formatTechnicalPosition, type TechnicalBook, type TechnicalPage } from "@/lib/cnc/technical-detailing";
import { TechnicalDrawing } from "./TechnicalDrawing";
import { TechnicalTitleBlock, type TechnicalTitleFields } from "./TechnicalTitleBlock";

export const TECHNICAL_PAGE_TITLES = {
  overview: "Vista geral do mobiliário",
  views: "Vistas e cotas do módulo",
  panels: "Identificação das peças",
  features: "Furos, dobradiças e usinagens",
};

const FEATURE_LABELS = { hole: "Furo", hinge: "Dobradiça", machining: "Usinagem" };

export function TechnicalSheet({ book, page, fields }: {
  book: TechnicalBook;
  page: TechnicalPage;
  fields: TechnicalTitleFields;
}) {
  const panels = page.module?.panels ?? book.panels;
  return (
    <article className="td-sheet">
      <div className="td-sheet-content">
        <h2 className="td-sheet-label">{TECHNICAL_PAGE_TITLES[page.kind]}</h2>
        {(page.kind === "overview" || page.kind === "views") && (
          <div className="td-views">
            <TechnicalDrawing panels={panels} view="front" />
            <TechnicalDrawing panels={panels} view="side" />
            <TechnicalDrawing panels={panels} view="plan" />
            <TechnicalDrawing panels={panels} view="iso" />
          </div>
        )}
        {page.kind === "panels" && (
          <div className="td-schedule">
            <div>
              <TechnicalDrawing panels={panels} view="iso" identified={page.rows} />
              <h3>Conferência para montagem</h3>
              <ol>
                <li>Separe as peças pelo módulo e confira os códigos e as dimensões.</li>
                <li>Use as referências P para localizar os painéis e conferir a orientação de faces e bordas.</li>
                <li>Confira ferragens e fixações com o projeto antes de montar. Verifique o esquadro e o nível no local.</li>
              </ol>
              <p>A posição X/Y/Z usa os extremos mínimos do painel em relação aos mínimos do módulo. Use Z para conferir a altura de cada peça dentro do conjunto.</p>
            </div>
            <table>
              <thead><tr><th scope="col">Ref.</th><th scope="col">Peça e material</th><th scope="col">Maior × menor × esp.</th><th scope="col">Posição X/Y/Z</th></tr></thead>
              <tbody>
                {page.rows.map(({ reference, part, dimensions, min }) => (
                  <tr key={reference}>
                    <th scope="row">{reference}</th>
                    <td><strong>{part.id}</strong> · {part.description || part.name}
                      <small>{part.materialName || part.material}{part.shapeIssue ? " · Contorno a conferir*" : ""}</small>
                    </td>
                    <td className="td-numbers">{dimensions.map(formatMillimeters).join(" × ")}</td>
                    <td className="td-numbers">{formatTechnicalPosition(min, page.module.origin)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {page.kind === "features" && (
          <div className="td-schedule">
            <div>
              <TechnicalDrawing panels={panels} view="iso" callouts={page.rows.map(({ reference, feature }) => ({
                reference, position: feature.position, lines: feature.lines,
              }))} />
              <h3>Localização das operações</h3>
              <p>As referências F marcam os registros reconhecidos no arquivo. Para localizar uma peça vinculada, consulte sua referência P na prancha de peças do módulo.</p>
              <p>X, Y e Z indicam o centro da geometria, medido a partir dos mínimos dos painéis do módulo nos eixos do projeto.</p>
            </div>
            <table>
              <thead><tr><th scope="col">Ref.</th><th scope="col">Operação</th><th scope="col">Peça</th><th scope="col">Centro X/Y/Z</th></tr></thead>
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
      <TechnicalTitleBlock fields={fields} />
    </article>
  );
}
