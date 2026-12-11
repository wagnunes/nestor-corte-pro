import { formatMillimeters, formatTechnicalPosition, type TechnicalBook, type TechnicalPage } from "@/lib/cnc/technical-detailing";
import { TechnicalDrawing } from "./TechnicalDrawing";

export const TECHNICAL_PAGE_TITLES = {
  overview: "Vista geral do mobiliário",
  views: "Vistas e cotas do módulo",
  panels: "Identificação das peças",
  features: "Furos, dobradiças e usinagens",
};

const FEATURE_LABELS = { hole: "Furo", hinge: "Dobradiça", machining: "Usinagem" };

export function TechnicalSheet({ book, page, number, total }: {
  book: TechnicalBook;
  page: TechnicalPage;
  number: number;
  total: number;
}) {
  const panels = page.module?.panels ?? book.panels;
  return (
    <article className="td-sheet">
      <header className="td-sheet-header">
        <div>
          <p>Detalhamento técnico</p>
          <h2>{TECHNICAL_PAGE_TITLES[page.kind]}</h2>
        </div>
        <div className="td-sheet-context">
          <strong>{book.name}</strong>
          <span>{page.module?.label ?? `${book.modules.length.toLocaleString("pt-BR")} módulos`} · {panels.length.toLocaleString("pt-BR")} peças</span>
        </div>
      </header>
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
      <footer className="td-sheet-footer">
        <div>
          <strong>Nestor Corte Pro</strong><span className="td-file">{book.fileName}</span>
        </div>
        <div>
          <span>mm · Sem escala de impressão · Traçado em transparência</span>
          {page.kind === "overview" && <span>Cotas externas do mobiliário. Confira as medidas no local antes da instalação.</span>}
          {page.kind === "views" && <span>{page.module.features.length
            ? "Consulte as pranchas de peças e operações deste módulo."
            : "Nenhuma furação, dobradiça ou usinagem reconhecida neste módulo."}</span>}
          {page.kind === "panels" && page.rows.some(({ part }) => part.shapeIssue) &&
            <span>* Contorno inválido no arquivo. Confira a forma no projeto original.</span>}
          {page.kind === "features" && <span>— indica que o painel da operação não foi identificado na importação.</span>}
        </div>
        <strong className="td-page-number">{number} / {total}</strong>
      </footer>
    </article>
  );
}
