import type { SheetOrigin } from "@/lib/cnc/coordinates";

interface CoordinateAxesProps {
  className?: string;
  /** Canto da chapa usado como ponto zero; as setas apontam para dentro da chapa. */
  origin?: SheetOrigin;
}

/** Indicador fixo da convenção física da chapa; não participa do zoom nem altera coordenadas. */
export function CoordinateAxes({ className = "", origin = "bl" }: CoordinateAxesProps) {
  const mirrorX = origin === "br" || origin === "tr";
  const mirrorY = origin === "tl" || origin === "tr";
  const ox = mirrorX ? 70 : 34;
  const oy = mirrorY ? 30 : 62;
  const xDir = mirrorX ? -1 : 1;
  const yDir = mirrorY ? 1 : -1; // tela: -1 = para cima
  const xEnd = ox + xDir * 54;
  const yEnd = oy + yDir * 52;
  const label = `Origem no canto ${origin === "bl" ? "inferior esquerdo" : origin === "br" ? "inferior direito" : origin === "tl" ? "superior esquerdo" : "superior direito"}; X e Y positivos apontam para dentro da chapa; Z positivo acima da mesa`;
  return (
    <div
      className={`pointer-events-none absolute z-10 rounded border border-border bg-card/90 p-1 shadow-sm ${className}`}
      aria-label={label}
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
        <line x1={ox} y1={oy} x2={xEnd} y2={oy} stroke="var(--color-critical)" strokeWidth="3" markerEnd="url(#axis-x-arrow)" />
        <line x1={ox} y1={oy} x2={ox} y2={yEnd} stroke="var(--color-success)" strokeWidth="3" markerEnd="url(#axis-y-arrow)" />
        <line x1={ox} y1={oy} x2={ox - 25} y2={oy + 22} stroke="var(--color-info)" strokeWidth="3" markerEnd="url(#axis-z-plus-arrow)" />
        <line x1={ox} y1={oy} x2={ox + 23} y2={oy - 21} stroke="var(--color-info)" strokeWidth="2" />
        <circle cx={ox} cy={oy} r="3" fill="var(--color-foreground)" />
        <text x={xEnd + xDir * 2} y={oy + 5} fill="var(--color-critical)" fontSize="11" fontWeight="700" textAnchor={mirrorX ? "end" : "start"}>X+</text>
        <text x={ox + 5} y={yEnd + (mirrorY ? 11 : 3)} fill="var(--color-success)" fontSize="11" fontWeight="700">Y+</text>
        <text x={ox - 33} y={oy + 29} fill="var(--color-info)" fontSize="11" fontWeight="700">Z+</text>
        <text x={ox + 24} y={oy - 22} fill="var(--color-info)" fontSize="11" fontWeight="700">Z−</text>
        <text x={ox + 5} y={mirrorY ? oy - 6 : oy + 14} fill="var(--color-muted-foreground)" fontSize="9">0,0</text>
      </svg>
    </div>
  );
}
