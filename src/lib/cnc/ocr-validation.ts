/**
 * Validação automática pós-OCR (importação de PDF).
 * Checa consistência dimensional (unidade mm, faixas plausíveis), compatibilidade
 * com espessura/material do cabeçalho e limites da chapa do projeto.
 * Qualquer inconformidade CRÍTICA bloqueia a exportação até revisão do usuário.
 */
import type { Piece, ProjectSettings } from "./types";
import { NOT_INFORMED } from "./types";

export type OcrSeverity = "CRITICAL" | "WARNING" | "INFO";

export interface OcrIssue {
  severity: OcrSeverity;
  code: string;
  message: string;
  pieceCode?: string | undefined;
}

export interface OcrValidationReport {
  file: string;
  method: string;
  at: string;
  issues: OcrIssue[];
  counts: Record<OcrSeverity, number>;
  /** true => exportação bloqueada por inconformidade dimensional */
  blocking: boolean;
}

/** Espessuras nominais de MDF/MDP usuais no mercado (mm). */
const NOMINAL_THICKNESS = [3, 4, 6, 8, 9, 10, 12, 15, 18, 20, 25, 30, 35, 36];
/** Faixa plausível para peças de marcenaria, em mm. */
const MIN_DIM = 20;
const MAX_DIM = 3200;

export function validateOcrImport(
  pieces: Piece[],
  header: { material: string; thickness: number | null },
  settings: ProjectSettings,
  meta: { file: string; method: string },
): OcrValidationReport {
  const issues: OcrIssue[] = [];
  const add = (severity: OcrSeverity, code: string, message: string, pieceCode?: string) =>
    issues.push({ severity, code, message, pieceCode });

  const sheet = settings.sheet;
  const usableW = sheet.width - 2 * sheet.margin;
  const usableH = sheet.height - 2 * sheet.margin;

  // ---- Cabeçalho: material e espessura ----
  if (!header.material || header.material === NOT_INFORMED) {
    add("WARNING", "HEADER_MATERIAL", "Material não informado no cabeçalho do PDF — não foi inferido nenhum valor.");
  }
  if (header.thickness === null) {
    add(
      "CRITICAL",
      "HEADER_THICKNESS_MISSING",
      "Espessura não lida no cabeçalho do PDF. Sem espessura confirmada não é possível validar furos passantes nem gerar DXF confiável.",
    );
  } else {
    if (header.thickness <= 0 || header.thickness > 100) {
      add(
        "CRITICAL",
        "HEADER_THICKNESS_RANGE",
        `Espessura lida (${header.thickness} mm) fora da faixa plausível (0–100 mm) — provável erro de OCR ou unidade diferente de mm.`,
      );
    } else if (!NOMINAL_THICKNESS.includes(Math.round(header.thickness))) {
      add(
        "WARNING",
        "HEADER_THICKNESS_NOMINAL",
        `Espessura ${header.thickness} mm não corresponde a nenhuma espessura nominal usual (${NOMINAL_THICKNESS.join(", ")} mm). Confirme antes de exportar.`,
      );
    }
    if (sheet.thickness !== null && Math.abs(header.thickness - sheet.thickness) > 0.5) {
      add(
        "WARNING",
        "THICKNESS_MISMATCH",
        `Espessura do PDF (${header.thickness} mm) diferente da espessura da chapa do projeto (${sheet.thickness} mm).`,
      );
    }
  }

  // ---- Consistência de unidade: OCR em cm/m produz valores muito pequenos ----
  const dims = pieces.flatMap((p) => [p.width, p.height]).filter((d): d is number => typeof d === "number" && d > 0);
  const maxDim = dims.length ? Math.max(...dims) : 0;
  if (pieces.length > 0 && maxDim > 0 && maxDim < 300) {
    add(
      "CRITICAL",
      "UNIT_SUSPECT",
      `Maior dimensão lida é ${maxDim} — valores incompatíveis com milímetros em marcenaria. Provável leitura em cm/polegadas ou dígitos perdidos no OCR.`,
    );
  }
  if (maxDim > MAX_DIM) {
    add(
      "CRITICAL",
      "UNIT_OVERFLOW",
      `Maior dimensão lida é ${maxDim} mm, acima do limite físico de chapa (${MAX_DIM} mm) — dígito extra no OCR.`,
    );
  }

  const seen = new Map<string, number>();

  for (const p of pieces) {
    const label = `${p.code} (${p.name})`;
    seen.set(p.code, (seen.get(p.code) ?? 0) + 1);

    if (p.width === null || p.height === null) {
      add("CRITICAL", "DIM_UNREAD", `${label}: dimensão não reconhecida pelo OCR.`, p.code);
      continue;
    }
    if (p.width <= 0 || p.height <= 0) {
      add("CRITICAL", "DIM_INVALID", `${label}: dimensão inválida ${p.width} × ${p.height} mm.`, p.code);
      continue;
    }
    // faixa plausível
    const min = Math.min(p.width, p.height);
    const max = Math.max(p.width, p.height);
    if (max > usableW && max > usableH) {
      add(
        "CRITICAL",
        "DIM_OVER_SHEET",
        `${label}: ${p.width} × ${p.height} mm excede a área útil da chapa (${usableW} × ${usableH} mm).`,
        p.code,
      );
    }
    if (min < MIN_DIM) {
      add(
        "WARNING",
        "DIM_TINY",
        `${label}: menor dimensão ${min} mm abaixo de ${MIN_DIM} mm — confirme se o OCR não perdeu um dígito.`,
        p.code,
      );
    }
    if (!Number.isInteger(p.width) || !Number.isInteger(p.height)) {
      add(
        "WARNING",
        "DIM_DECIMAL",
        `${label}: dimensões com decimais (${p.width} × ${p.height}) — listas de corte normalmente usam mm inteiros.`,
        p.code,
      );
    }
    if (max / min > 60) {
      add(
        "WARNING",
        "DIM_RATIO",
        `${label}: proporção extrema ${max} : ${min} — verifique se as colunas Compr./Largura foram lidas corretamente.`,
        p.code,
      );
    }
    // quantidade
    if (!Number.isInteger(p.quantity) || p.quantity < 1 || p.quantity > 999) {
      add("CRITICAL", "QTY_INVALID", `${label}: quantidade implausível (${p.quantity}).`, p.code);
    }
    // espessura por peça vs cabeçalho
    if (p.thickness !== null && header.thickness !== null && Math.abs(p.thickness - header.thickness) > 0.5) {
      add(
        "CRITICAL",
        "PIECE_THICKNESS_MISMATCH",
        `${label}: espessura ${p.thickness} mm divergente da espessura do cabeçalho (${header.thickness} mm).`,
        p.code,
      );
    }
    if (p.thickness === null) {
      add("WARNING", "PIECE_THICKNESS_MISSING", `${label}: espessura não informada.`, p.code);
    }
    if (!p.material || p.material === NOT_INFORMED) {
      add("WARNING", "PIECE_MATERIAL_MISSING", `${label}: material não informado.`, p.code);
    } else if (header.material !== NOT_INFORMED && p.material !== header.material) {
      add(
        "WARNING",
        "PIECE_MATERIAL_MISMATCH",
        `${label}: material "${p.material}" diferente do cabeçalho "${header.material}".`,
        p.code,
      );
    }
  }

  for (const [code, n] of seen) {
    if (n > 1) add("WARNING", "CODE_DUPLICATE", `Código ${code} repetido em ${n} linhas do PDF.`, code);
  }

  if (pieces.length === 0) {
    add("CRITICAL", "NO_PIECES", "Nenhuma peça válida reconhecida no PDF.");
  } else {
    add(
      "INFO",
      "SUMMARY",
      `${pieces.length} linhas verificadas · ${pieces.reduce((a, p) => a + p.quantity, 0)} peças · faixa dimensional ${Math.min(
        ...dims,
      )}–${maxDim} mm.`,
    );
  }

  const counts: Record<OcrSeverity, number> = { CRITICAL: 0, WARNING: 0, INFO: 0 };
  for (const i of issues) counts[i.severity] += 1;

  return {
    file: meta.file,
    method: meta.method,
    at: new Date().toISOString(),
    issues,
    counts,
    blocking: counts.CRITICAL > 0,
  };
}
