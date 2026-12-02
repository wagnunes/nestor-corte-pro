import { useState } from "react";

/**
 * Zona de arrastar-e-soltar usada pela tela Início (importação de peças) e
 * pela aba Configurações (ferramentas e auditoria Felder).
 *
 * Paleta discreta: o fundo e as ações continuam usando as cores do tema Nestor,
 * com um acento diferente em cada importador.
 */
export type ImporterAccent = "blue" | "green" | "cyan" | "amber" | "violet" | "rose";

export const IMPORTER_COLORS: Record<ImporterAccent, string> = {
  blue: "#7CC7FF",
  green: "#7EE0B5",
  cyan: "#74D8FF",
  amber: "#F3C97A",
  violet: "#B9A0FF",
  rose: "#F2A8C5",
};

/** Ícone inspirado no arquivo de referência: arco de entrada e seta para baixo. */
export function ImportArrowIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 12V8.5A3.5 3.5 0 0 1 8.5 5h15A3.5 3.5 0 0 1 27 8.5V12" />
      <path d="M16 12v14" />
      <path d="m10.5 20.5 5.5 5.5 5.5-5.5" />
    </svg>
  );
}

export function DropZone({
  title,
  accept,
  hint,
  accent,
  multiple,
  disabled,
  backgroundLogo,
  onText,
  onFile,
  onFiles,
}: {
  title: string;
  accept: string;
  hint?: string;
  accent: ImporterAccent;
  multiple?: boolean;
  disabled?: boolean;
  backgroundLogo?: string;
  onText?: (text: string, name: string) => void;
  onFile?: (file: File) => void;
  onFiles?: (files: File[]) => void;
}) {
  const [over, setOver] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const color = IMPORTER_COLORS[accent];
  const highlighted = !disabled && (over || hovered || focused);
  const read = (files: File[]) => {
    if (disabled || files.length === 0) return;
    if (onFiles) {
      onFiles(files);
      return;
    }
    const file = files[0];
    if (!file) return;
    if (onFile) {
      onFile(file);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => onText?.(String(reader.result ?? ""), file.name);
    reader.readAsText(file, "utf-8");
  };

  return (
    <div
      data-import-accent={accent}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
      }}
      onDragOver={(event) => {
        event.preventDefault();
        if (!disabled) setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        read(Array.from(event.dataTransfer.files));
      }}
      className={`panel import-dropzone relative isolate flex min-h-32 flex-col items-center justify-center gap-1.5 overflow-hidden p-3 text-center transition-[background-color,border-color,box-shadow] duration-200 ${disabled ? "opacity-60" : ""}`}
      style={{
        borderColor: `color-mix(in oklab, var(--color-border) ${highlighted ? "50%" : "77%"}, ${color})`,
        background: `color-mix(in oklab, var(--color-card) ${highlighted ? "89%" : "96%"}, ${color})`,
        boxShadow: highlighted
          ? `0 0 0 1px color-mix(in oklab, ${color} 14%, transparent), 0 6px 24px -18px color-mix(in oklab, ${color} 55%, transparent)`
          : undefined,
      }}
    >
      <span
        className="pointer-events-none absolute inset-x-4 top-0 h-px opacity-75"
        style={{ background: `linear-gradient(90deg, transparent, ${color}, transparent)` }}
        aria-hidden="true"
      />
      {backgroundLogo && (
        <img
          src={backgroundLogo}
          alt=""
          aria-hidden="true"
          className="import-dropzone__logo pointer-events-none absolute"
        />
      )}
      <span
        className="relative z-10 flex size-9 items-center justify-center rounded-lg border"
        style={{
          color: `color-mix(in oklab, var(--color-foreground) 26%, ${color})`,
          borderColor: `color-mix(in oklab, var(--color-border) 78%, ${color})`,
          background: `color-mix(in oklab, var(--color-card) 92%, ${color})`,
        }}
      >
        <ImportArrowIcon className="size-7" />
      </span>
      <p className="relative z-10 text-sm font-medium text-foreground">{title}</p>
      <p className="relative z-10 text-xs leading-relaxed text-muted-foreground">
        {hint ?? (multiple ? "Arraste os arquivos aqui ou selecione" : "Arraste o arquivo aqui ou selecione")}
      </p>
      <div className="relative z-10 mt-1 flex flex-wrap items-center justify-center gap-2">
        <label
          className={`inline-flex items-center justify-center rounded border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring ${disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}
        >
          {multiple ? "Selecionar arquivos" : "Selecionar arquivo"}
          <input
            type="file"
            aria-label={`Selecionar ${multiple ? "arquivos" : "arquivo"}: ${title}`}
            accept={accept}
            multiple={multiple}
            disabled={disabled}
            className="sr-only"
            onChange={(event) => {
              read(Array.from(event.target.files ?? []));
              event.target.value = "";
            }}
          />
        </label>
      </div>
    </div>
  );
}
