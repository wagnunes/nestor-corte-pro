import { describe, expect, it } from "vitest";
import { buildLabels, labelSvg, labelsHtml, instanceCode, type LabelData } from "./labels";
import type { Piece, Project } from "./types";

const label: LabelData = {
  key: "1", client: "Cliente teste", project: "Projeto teste", module: "8295", piece: "4374 - Fundo",
  code: "4374", length: 450, width: 380, thickness: 15, material: "MDF", sheetLabel: "MDF 01",
  instanceLabel: "1.A", banding: { top: false, bottom: false, left: false, right: false },
  grain: "vertical", operations: [],
};

describe("sincronismo de código entre nesting e etiquetas", () => {
  it("não incrementa novamente o copyIndex do nesting, que começa em 1", () => {
    const letters = new Map([["primeira", "A"], ["segunda", "B"]]);
    expect(instanceCode(letters, "segunda", 1)).toBe("1.B");
    expect(instanceCode(letters, "segunda", 2)).toBe("2.B");
  });
});

describe("configuração e prévia de etiquetas", () => {
  it("deita o croqui vertical e troca somente as cotas visuais", () => {
    const vertical = { ...label, length: 176, width: 497 };
    const svg = labelSvg(vertical);
    expect(svg).toMatch(/transform="rotate\(90 [\d.]+ [\d.]+\)"/);
    expect(svg).toContain(">497</text>");
    expect(svg).toContain(">176</text>");
    expect(labelsHtml([vertical])).toContain('transform="rotate(90');
    expect(vertical.length).toBe(176);
    expect(vertical.width).toBe(497);
  });

  it("não gira um croqui já horizontal", () => {
    const svg = labelSvg({ ...label, length: 715, width: 204 });
    expect(svg).not.toContain('transform="rotate(90 ');
    expect(svg).toContain(">715</text>");
    expect(svg).toContain(">204</text>");
  });


  it("usa as mesmas dimensões, margem e campos no SVG da prévia e da impressão", () => {
    const options = { widthMm: 100, heightMm: 70, marginMm: 3, visibleFields: { client: false, barcode: false } };
    const svg = labelSvg(label, options);
    const html = labelsHtml([label], options);
    expect(svg).toContain('viewBox="0 0 1000 700"');
    expect(svg).toContain('x="30.00" y="30.00"');
    expect(svg).toContain("Peça: 4374 - Fundo");
    expect(svg).not.toContain("Cliente: Cliente teste");
    expect(html).toContain("@page{size:100mm 70mm;margin:0}");
    expect(html).toContain(svg);
  });

  it('mostra "Chapa" e o número sequencial da chapa em negrito no cabeçalho', () => {
    const svg = labelSvg(label);
    expect(svg).toContain('<tspan font-weight="700">Chapa</tspan> <tspan font-weight="900" font-size="1.3em">01</tspan>');
    expect(svg).not.toContain('MDF <tspan');
    const fallback = labelSvg({ ...label, sheetLabel: "Chapa —" });
    expect(fallback).toContain(">Chapa —</text>");
    expect(fallback).not.toContain("<tspan");
  });


  it("aplica margens da folha e espaçamento no modo A4", () => {
    const html = labelsHtml([label], { layout: "a4", marginMm: 4, pageMarginMm: 8, gapMm: 3 });
    expect(html).toContain("@page{size:A4 portrait;margin:8mm}");
    expect(html).toContain("gap:3mm");
    expect(html).toContain('x="40.00" y="40.00"');
  });

  it("posiciona as siglas B2 fora do retângulo do croqui", () => {
    const withColoredTape: LabelData = {
      ...label,
      banding: { top: true, bottom: true, left: true, right: true },
      tapes: { top: "Carvalho", bottom: "Carvalho", left: "Carvalho", right: "Carvalho" },
    };
    const svg = labelSvg(withColoredTape);
    const rect = svg.match(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" fill="none"/);
    expect(rect).not.toBeNull();
    if (!rect) return;
    const [, xText, yText, wText, hText] = rect;
    const x = Number(xText);
    const y = Number(yText);
    const w = Number(wText);
    const h = Number(hText);
    // Verifica posição com tolerância de 0,05px para evitar falhas por arredondamento.
    const positions = [...svg.matchAll(/<text[^>]* x="([\d.]+)" y="([\d.]+)"/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
    const expectNear = (ex: number, ey: number) => {
      expect(positions.some((p) => Math.abs(p.x - ex) <= 0.05 && Math.abs(p.y - ey) <= 0.05)).toBe(true);
    };
    expectNear(x + w / 2, y - 15);
    expectNear(x + w / 2, y + h + 15);
    expectNear(x - 15, y + h / 2);
    expectNear(x + w + 15, y + h / 2);
  });

  it("corrige a etiqueta JULIO_E_ANA_PAULA: Branco TX é B1 e Off White Suave é B2 no croqui e na legenda", () => {
    const d: LabelData = {
      ...label,client:"JULIO_E_ANA_PAULA",project:"1_BWC",module:"2264",
      piece:"11402 - BASE_INF",code:"11402",
      length:869,width:570,thickness:15.5,material:"BRANCO_TX_ULTRA_15MM",
      instanceLabel:"1.AT",
      banding:{top:true,bottom:true,left:true,right:true},
      tapes:{
        top:"Branco TX 0.45mm",
        bottom:"Off White Suave 0.45mm",
        left:"Branco TX 0.45mm",
        right:"Branco TX 0.45mm",
      },
      tapeList:[
        {name:"Branco TX 0.45mm",color:"#dc2626"},
        {name:"Off White Suave 0.45mm",color:"#2563eb"},
      ],
    };
    const svg=labelSvg(d);
    expect(svg).toContain("B1: Branco TX 0.45mm  |  B2: Off White Suave 0.45mm");
    expect(svg).not.toContain("B1: Off White Suave");
    expect(svg.match(/>B1<\/text>/g)).toHaveLength(3);
    expect(svg.match(/>B2<\/text>/g)).toHaveLength(1);
    expect(labelsHtml([d])).toContain(svg);
  });

  it("B1/B2 acompanham o MATERIAL da fita mesmo quando a borda Off White aparece primeiro", () => {
    const d: LabelData = {
      ...label,
      banding:{top:true,bottom:true,left:false,right:false},
      tapes:{top:"Off White Suave 0,45mm",bottom:"Branco TX 0,45mm",left:null,right:null},
      tapeList:[
        {name:"Off White Suave 0,45mm",color:"#2563eb"},
        {name:"Branco TX 0,45mm",color:"#dc2626"},
      ],
    };
    const svg=labelSvg(d);
    expect(svg).toContain("B2: Off White Suave 0,45mm  |  B1: Branco TX 0,45mm");
    // O primeiro B2 é a aresta de cima; o seguinte B1 é a de baixo.
    expect(svg.indexOf(">B2</text>")).toBeLessThan(svg.indexOf(">B1</text>"));
    expect(svg.match(/>B1<\/text>/g)).toHaveLength(1);
    expect(svg.match(/>B2<\/text>/g)).toHaveLength(1);
  });

  it("fitas distintas com Branco no nome não recebem códigos B1 duplicados", () => {
    const d: LabelData = {
      ...label,
      banding:{top:true,bottom:true,left:true,right:false},
      tapes:{
        top:"Branco TX 0,45mm",bottom:"Branco Liso 0,45mm",
        left:"Off White Suave 0,45mm",right:null,
      },
      tapeList:[
        {name:"Branco TX 0,45mm",color:"#dc2626"},
        {name:"Branco Liso 0,45mm",color:"#2563eb"},
        {name:"Off White Suave 0,45mm",color:"#16a34a"},
      ],
    };
    const svg=labelSvg(d);
    expect(svg).toContain("B1: Branco TX 0,45mm");
    expect(svg).toContain("B2: Branco Liso 0,45mm");
    expect(svg).toContain("B3: Off White Suave 0,45mm");
    expect(svg.match(/>B1<\/text>/g)).toHaveLength(1);
    expect(svg.match(/>B2<\/text>/g)).toHaveLength(1);
    expect(svg.match(/>B3<\/text>/g)).toHaveLength(1);
  });

  it("desloca cada elemento em X/Y sem mover os demais e compartilha o SVG com a impressão", () => {
    const options = {
      company: "Oficina", logoDataUrl: "data:image/png;base64,AAAA",
      offsets: {
        project: { x: 2, y: -1 }, dimensions: { x: -3, y: 2 },
        sketch: { x: 0, y: 4 }, logo: { x: 1, y: 1 },
        barcode: { x: -2, y: 0 }, instance: { x: 0, y: -2 },
        material: { x: 1, y: 0 }, company: { x: 0, y: 1 },
      },
    };
    const svg = labelSvg(label, options);
    expect(svg).toContain('data-label-element="project" transform="translate(20.00 -10.00)"');
    expect(svg).toContain('data-label-element="dimensions" transform="translate(-30.00 20.00)"');
    expect(svg).toContain('data-label-element="sketch" transform="translate(0.00 40.00)"');
    expect(svg).toContain('data-label-element="logo" transform="translate(10.00 10.00)"');
    expect(svg).toContain('data-label-element="barcode" transform="translate(-20.00 0.00)"');
    expect(svg).toContain('data-label-element="instance" transform="translate(0.00 -20.00)"');
    expect(svg).toContain('data-label-element="material" transform="translate(10.00 0.00)"');
    expect(svg).toContain('data-label-element="company" transform="translate(0.00 10.00)"');
    expect(svg).not.toContain('data-label-element="module"');
    expect(labelsHtml([label], options)).toContain(svg);
    expect(labelSvg(label)).not.toContain('data-label-element=');
    expect(labelSvg(label, { widthMm: 80, offsets: { project: { x: 2, y: 0 } } })).toContain('transform="translate(25.00 0.00)"');
    expect(labelSvg(label, { visibleFields: { project: false }, offsets: { project: { x: 2, y: 0 } } })).not.toContain('data-label-element="project"');
  });
});

describe("códigos de fita na descrição da peça", () => {
  const piece = (over: Partial<Piece>): Piece => ({
    id: "p1", code: "222936", name: "222936 - Base", material: "MDF BRANCO", thickness: 18,
    width: 451, height: 314, quantity: 1, grainDirection: "vertical", rotationLocked: false,
    edgeBanding: { top: true, bottom: true, left: true, right: true },
    edgeTapes: { top: "FITA MDF 0,45", bottom: "FITA MDF 0,45", left: "FITA MDF 0,45", right: "FITA MDF 0,45" },
    face: "TOP", operations: [], origin: { file: "222936.f4g", line: null, jsonPath: null },
    ...over,
  });
  const project = {
    id: "proj", name: "Projeto teste", client: "Cliente teste", projectRef: "", responsible: "",
    date: "", notes: "",
    settings: {
      sheet: { width: 2740, height: 1840, margin: 10, gap: 12, material: "MDF BRANCO" },
      unit: "mm", origin: "bottom-left", scale: "1:1", precision: 2,
      allowRotation: true, grainMandatory: false, dogbone: "OFF", defaultToolDiameter: 8,
    },
  } as unknown as Project;

  it("remove os códigos de fita do nome exibido na etiqueta, mantendo o restante", () => {
    const labels = buildLabels(project, [
      piece({ name: "Base F0.45E0.45D0.45T0.45" }),
      piece({ id: "p2", code: "222937", name: "222937 - Lateral F0.45 T0.45" }),
      piece({ id: "p3", code: "222938", name: "222938 - Prateleira T19" }),
    ], null);
    const shown = labels.map((l) => l.piece);
    expect(shown[0]).toBe("222936 - Base");
    expect(shown[1]).toBe("222937 - Lateral");
    expect(shown[2]).toBe("222938 - Prateleira T19");
    const svg = labelSvg(labels[0]!);
    expect(svg).toContain("Peça: 222936 - Base");
    expect(svg).not.toContain("F0.45");
  });

  it("usa apenas o código quando o nome é só códigos de fita", () => {
    const labels = buildLabels(project, [piece({ name: "F0.45E0.45D0.45T0.45" })], null);
    expect(labels[0]!.piece).toBe("222936");
    const svg = labelSvg(labels[0]!);
    expect(svg).toContain("Peça: 222936");
    expect(svg).not.toContain("0.45");
  });

  it("troca macros do Promob não preenchidas pelo código da peça", () => {
    const labels = buildLabels(project, [piece({ code: "B!LAT_SUP_ESQ", name: "#DESC_AMB#!#DESC_AGR#" })], null);
    expect(labels[0]!.piece).toBe("B!LAT_SUP_ESQ");
    const svg = labelSvg(labels[0]!);
    expect(svg).toContain("Peça: B!LAT_SUP_ESQ");
    expect(svg).not.toContain("DESC_AMB");
  });
});
describe("QR Code da etiqueta", () => {
  it("codifica o ID único da peça e pode ser ocultado", () => {
    expect(labelSvg(label)).toContain('data-qr="4374"');
    expect(labelSvg(label, { visibleFields: { qrcode: false } })).not.toContain("data-qr");
  });
});

describe("código de barras da etiqueta de sobra", () => {
  const sobra: LabelData = {
    ...label,
    module: "SOBRA",
    code: "S01011840900",
    length: 1840,
    width: 900,
    thickness: 15,
  };

  it("codifica largura, altura, espessura e tipo do material, sem letras nas medidas", () => {
    const svg = labelSvg(sobra);
    expect(svg).toContain('data-barcode="1840-900-15-MDF"');
    expect(svg).not.toContain('data-barcode="11840900"');
    expect(svg).not.toContain('data-barcode="L1840xA900xT15"');
  });

  it("omite o trecho da espessura e do material quando não existem", () => {
    const svg = labelSvg({ ...sobra, thickness: null, material: "" });
    expect(svg).toContain('data-barcode="1840-900"');
  });

  it("gera etiqueta de 1579×780×25 legível sem acentos e sem repetir 25mm", () => {
    const svg = labelSvg({
      ...sobra,
      length: 1579, width: 780, thickness: 25,
      material: "Jequitibá Trend 25mm",
      client: "Cliente",
    }, { widthMm: 100, heightMm: 60 });
    expect(svg).toContain('data-barcode="1579-780-25-JEQUITIBA TREND"');
    expect(svg).toContain("Jequitibá Trend 25mm");
    expect(svg).not.toContain("Jequitibá Trend 25mm 25mm");
    expect(svg).toContain("1579 × 780 mm");
  });

  it("mostra o nome do cliente entre o cabeçalho e o material", () => {
    const svg = labelSvg(sobra);
    expect(svg).toContain(">Cliente teste</text>");
    const empty = labelSvg({ ...sobra, client: "—" });
    expect(empty).not.toContain(">Cliente teste</text>");
    expect(empty).not.toContain(">—</text>");
  });
});

describe("tamanhos do logo, QR Code e código de barras", () => {
  const logo = "data:image/png;base64,AAAA";
  /** Tamanho do módulo do QR em unidades do SVG (proporcional ao lado configurado). */
  const qrModule = (svg: string): number => {
    const d = /data-qr="4374" d="([^"]+)"/.exec(svg)?.[1] ?? "";
    return Number(/h([\d.]+)/.exec(d)?.[1] ?? 0);
  };
  /** Borda direita do retângulo do croqui (não pode invadir o bloco QR/logo). */
  const sketchRight = (svg: string): number => {
    const rect = /<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" fill="none"/.exec(svg);
    return rect ? Number(rect[1]) + Number(rect[3]) : 0;
  };

  it("usa tamanhos maiores por padrão e compartilha com a impressão", () => {
    const svg = labelSvg(label, { logoDataUrl: logo });
    expect(svg).toContain('width="220.0"'); // logo 22 mm
    expect(svg).toContain('height="100"'); // código de barras 10 mm
    expect(sketchRight(svg)).toBeLessThan(500); // croqui não invade QR/logo maiores
    expect(labelsHtml([label], { logoDataUrl: logo })).toContain(svg);
  });

  it("permite ajustar cada tamanho em mm", () => {
    const base = labelSvg(label, { logoDataUrl: logo });
    const svg = labelSvg(label, {
      logoDataUrl: logo,
      sizes: { logo: { w: 30, h: 30 }, qrcode: 30, barcode: { w: 20, h: 5 } },
    });
    expect(svg).toContain('width="300.0"');
    expect(svg).toContain('height="50"');
    expect(qrModule(svg)).toBeCloseTo(qrModule(base) * 1.5, 1);
    expect(labelsHtml([label], { sizes: { qrcode: 30 } })).toContain(
      labelSvg(label, { sizes: { qrcode: 30 } }),
    );
  });
});
