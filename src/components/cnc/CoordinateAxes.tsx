interface CoordinateAxesProps {
  className?: string;
}

/** Indicador fixo da convenção física da chapa; não participa do zoom nem altera coordenadas. */
export function CoordinateAxes({ className = "" }: CoordinateAxesProps) {
  return (
    <div
      className={`pointer-events-none absolute z-10 rounded border border-border bg-card/90 p-1 shadow-sm ${className}`}
      aria-label="Origem no canto inferior esquerdo; X positivo à direita; Y positivo para cima; Z positivo acima da mesa"
    >
      <svg viewBox="0 0 104 92" className="h-[72px] w-[82px]" role="img" aria-hidden="true">
        <defs>
          <marker id="axis-x-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--color-critical)" />
          </marker>
          <marker id="axis-y-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--color-success)" />
          </marker>
          <marker id="axis-z-plus-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--color-info)" />
          </marker>
        </defs>
        <line x1="34" y1="62" x2="88" y2="62" stroke="var(--color-critical)" strokeWidth="3" markerEnd="url(#axis-x-arrow)" />
        <line x1="34" y1="62" x2="34" y2="10" stroke="var(--color-success)" strokeWidth="3" markerEnd="url(#axis-y-arrow)" />
        <line x1="34" y1="62" x2="9" y2="84" stroke="var(--color-info)" strokeWidth="3" markerEnd="url(#axis-z-plus-arrow)" />
        <line x1="34" y1="62" x2="57" y2="41" stroke="var(--color-info)" strokeWidth="2" />
        <circle cx="34" cy="62" r="3" fill="var(--color-foreground)" />
        <text x="89" y="67" fill="var(--color-critical)" fontSize="11" fontWeight="700">X+</text>
        <text x="39" y="13" fill="var(--color-success)" fontSize="11" fontWeight="700">Y+</text>
        <text x="1" y="91" fill="var(--color-info)" fontSize="11" fontWeight="700">Z+</text>
        <text x="58" y="40" fill="var(--color-info)" fontSize="11" fontWeight="700">Z−</text>
        <text x="39" y="76" fill="var(--color-muted-foreground)" fontSize="9">0,0</text>
      </svg>
    </div>
  );
}