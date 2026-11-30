import { describe, expect, it } from "vitest";
import { doorAndFrontIndices, sharedPreviewFeatures } from "./shared-scene";
import type { PromobPreviewFeature } from "./promob-preview-features";

describe("detalhes Promob no link público", () => {
  const hole: PromobPreviewFeature = {
    id: "op-1", kind: "hole", moduleId: "m1", label: "Furação",
    position: [5, 10, 18], span: 10, lines: [[[0, 10, 18], [10, 10, 18]]], code: "1010", depth: 12,
  };

  it("preserva as três camadas no JSON entregue pela RPC", () => {
    const features: PromobPreviewFeature[] = [
      hole,
      { ...hole, id: "op-2", kind: "machining", label: "Canal" },
      { ...hole, id: "hw-1", kind: "hinge", label: "Dobradiça" },
    ];
    const stored = sharedPreviewFeatures(features.map((feature) => ({ ...feature, internalKey: "ignorado" })));
    const response = JSON.parse(JSON.stringify({ scene: { previewFeatures: stored } }));
    expect(sharedPreviewFeatures(response.scene.previewFeatures)).toEqual(features);
  });

  it("aceita links antigos e descarta trilhos, duplicatas e coordenadas inválidas", () => {
    expect(sharedPreviewFeatures(undefined)).toEqual([]);
    expect(sharedPreviewFeatures([hole, hole, { ...hole, id: "rail", kind: "slide" },
      { ...hole, id: "invalid-point", position: [0, 1, Infinity] },
      { ...hole, id: "invalid-line", lines: [["a", "b"]] },
    ])).toEqual([hole]);
  });
});

describe("portas e frentes do ambiente compartilhado", () => {
  it("identifica portas e frentes explícitas na descrição ou nome", () => {
    expect(doorAndFrontIndices([
      { kind: "painel", description: "247-Porta Dir 1", name: "210345" },
      { kind: "painel", description: "Frente de gaveta", name: "210346" },
      { kind: "painel", description: "", name: "PORTAS_SUPERIORES" },
      { kind: "painel", description: "Frentes inferiores", name: "210347" },
    ])).toEqual([0, 1, 2, 3]);
  });
  it("identifica INT_ftr em nomes e descrições sem depender de porta/frente literal", () => {
    expect(doorAndFrontIndices([
      { kind: "painel", name: "INT_ftr_18mm_001", description: "" },
      { kind: "painel", name: "210455", description: "módulo 07 · INT_FTR" },
      { kind: "painel", name: "Int_fTr", description: "#DESC_AMB#!#DESC_AGR#" },
      { kind: "painel", name: "INT_prt_18mm", description: "Lateral" },
      { kind: "painel", name: "FTR_18mm", description: "Tampo" },
      { kind: "parede", name: "INT_ftr_parede", description: "Parede" },
    ])).toEqual([0, 1, 2, 4]);
  });
  it("mantém índices e reconhecimento anterior de portas e frentes no mesmo lote", () => {
    const parts = Object.freeze([
      Object.freeze({ kind: "painel", name: "INT_ftr_15mm", description: "" }),
      Object.freeze({ kind: "painel", name: "Lateral", description: "Painel esquerdo" }),
      Object.freeze({ kind: "painel", name: "Frente superior", description: "" }),
      Object.freeze({ kind: "painel", name: "Porta direita", description: "" }),
      Object.freeze({ kind: "parede", name: "Parede", description: "Frente do ambiente" }),
    ]);
    const original = JSON.stringify(parts);
    expect(doorAndFrontIndices(parts)).toEqual([0, 2, 3]);
    expect(JSON.stringify(parts)).toBe(original);
  });
  it("reconhece o padrão real FRT dos arquivos Promob compartilhados", () => {
    const parts = [
      { kind: "painel", name: "lNT-frt_18mm_4l", description: "" },
      { kind: "painel", name: "lNT-031_frt_18mm_4l", description: "#DESC_AMB#!#DESC_AGR#" },
      { kind: "painel", name: "aca_ilu_15mm_frt_4la", description: "" },
      { kind: "painel", name: "lNT-031_int_15mm_4l", description: "" },
      { kind: "painel", name: "lNT-cai_15mm_4l", description: "" },
      { kind: "painel", name: "lNT-pnl_18mm_4l", description: "" },
      { kind: "painel", name: "lNT-fnd_06mm_sla", description: "" },
      { kind: "painel", name: "frtacabamento", description: "" },
      { kind: "painel", name: "INT_ftr_15mm", description: "" },
      { kind: "parede", name: "lNT-031_frt_18mm_4l", description: "Parede" },
    ] as const;
    const original = JSON.stringify(parts);
    expect(doorAndFrontIndices(parts)).toEqual([0, 1, 2, 8]);
    expect(JSON.stringify(parts)).toBe(original);
  });
  it("reconhece frt ou ftr mesmo com variações de maiúsculas e separadores", () => {
    expect(doorAndFrontIndices([
      { kind: "painel", name: "INT-031_FRT-18mm", description: "" },
      { kind: "painel", name: "int ftr", description: "" },
      { kind: "painel", name: "lNT-031_FRt_15mm", description: "" },
      { kind: "painel", name: "PAINEL-frt-L", description: "" },
      { kind: "painel", name: "INTERIOR", description: "Frente de gaveta" },
    ])).toEqual([0, 1, 2, 3, 4]);
  });
  it("preserva paredes, outras peças e funções não informadas", () => {
    expect(doorAndFrontIndices([
      { kind: "parede", description: "Parede da frente", name: "PAREDE" },
      { kind: "painel", description: "Lateral", name: "Painel" },
      { kind: "painel", description: "Fundo de gaveta", name: "Suporte" },
      { kind: "painel", description: "", name: "210291" },
    ])).toEqual([]);
  });
  it("mantém a cena original e os índices estáveis", () => {
    const parts = Object.freeze([
      Object.freeze({ kind: "painel", description: "Fundo", name: "1" }),
      Object.freeze({ kind: "painel", description: "Porta", name: "2" }),
      Object.freeze({ kind: "painel", description: "Frente", name: "3" }),
    ]);
    const before = JSON.stringify(parts);
    expect(doorAndFrontIndices(parts)).toEqual([1, 2]);
    expect(JSON.stringify(parts)).toBe(before);
  });
});
