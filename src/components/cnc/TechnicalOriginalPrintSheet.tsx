import type { OriginalPrint } from "@/lib/cnc/promob-original-print";
import { formatMillimeters } from "@/lib/cnc/technical-detailing";
import { TechnicalSheetHeader, TechnicalTitleBlock, type TechnicalSheetInfo, type TechnicalTitleFields } from "./TechnicalTitleBlock";

/** The stored raster is a reference, not a calibrated drawing to measure on paper. */
export function TechnicalOriginalPrintSheet({ original, fields, info }: {
  original: OriginalPrint; fields: TechnicalTitleFields; info: TechnicalSheetInfo;
}) {
  return <article className="td-sheet">
    <div className="td-sheet-content td-original-print">
      <TechnicalSheetHeader title={`Prancha original · ${original.name}`} info={info} />
      {original.image ? <img src={original.image} alt={`Prancha salva no Promob · ${original.name}`}
        width={1024} height={768} fetchPriority="high" className="td-original-preview" />
        : <p>O arquivo não contém uma prévia legível desta prancha. As cotas disponíveis estão abaixo.</p>}
      <p>Referência visual gravada no arquivo. Não medir sobre esta imagem. As cotas abaixo preservam o texto do projetista; a distância é calculada no eixo indicado, sem medir a perspectiva.</p>
      <table aria-label="Cotas originais do Promob">
        <thead><tr><th>Cota do projetista (mm)</th><th>Eixo</th><th>Distância geométrica (mm)</th></tr></thead>
        <tbody>{original.dimensions.map((dimension, index) => <tr key={`${dimension.id}-${index}`}>
          <td>{dimension.drawing.label}</td><td>{dimension.axis}</td><td>{formatMillimeters(dimension.measured, false)}</td>
        </tr>)}</tbody>
      </table>
      <p>Elevações e cortes seguintes: desenhos complementares calculados da geometria importada. Uma cota original só é reutilizada quando pertence ao conjunto e ao eixo da vista.</p>
    </div>
    <TechnicalTitleBlock fields={fields} info={info} />
  </article>;
}