import {describe, expect, it} from "vitest";
import {parseF4g} from "./f4g-import";
import {buildFormat4ProfitH100} from "./format4-f4g";
import {defaultProject} from "./demo";
import {explainF4gOperation,validatedOriginalG231} from "./format4-operation-proof";
import type {CNCOperation, Piece} from "./types";

const raw = "G90G231T1004X-3Y 555.01Z-8U7K856P7R3O0W1S0;20";
const f4g = (cmd = raw) =>
  '[version]\nversioninfo="1.7.5.185"\n[/version]\n'+
  '[header]\nl=850\nh=580\nt=15\nisinch=0\n[/header]\n'+
  'G107P"TemplateDivinize"X(850/2)Y(580/2)V1W0S0Q0:\n'+
  'M21G241T1004Z(-t-0,2);(-t-0,2)D0I10J0K1V1S0B1\n'+cmd+"\n";
const project=defaultProject();

describe("segurança de operações F4G G231 e G81",()=>{
  it("reexporta somente canal G231 ativo e preservado, sem mudar parâmetros",()=>{
    const parsed=parseF4g(f4g(),"1454786A.f4g");
    const channel=parsed.piece.operations.find(x=>x.type==="CHANNEL")!;
    expect(channel).toBeDefined();
    expect(channel.x).toBe(-3);
    expect(channel.y).toBeCloseTo(551.51);
    expect(channel.width).toBe(856);
    expect(channel.height).toBe(7);
    expect(channel.depth).toBe(8);
    expect(validatedOriginalG231(channel)).toBe(raw);
    const result=buildFormat4ProfitH100(project,[parsed.piece]);
    expect(result.blocked).toEqual([]);
    expect(result.programs[0]?.text).toContain(raw);
    expect(result.programs[0]?.text.match(/G90G231/g)).toHaveLength(1);
  });
  it("bloqueia canal que foi editado ou rotacionado depois da importação",()=>{
    const parsed=parseF4g(f4g(),"1454786A.f4g");
    const ch=parsed.piece.operations[0]!;
    const moved: CNCOperation={...ch,y:ch.y!+2};
    expect(validatedOriginalG231(moved)).toBeNull();
    expect(buildFormat4ProfitH100(project,[{...parsed.piece,operations:[moved]}]).blocked[0]?.reason)
      .toContain("ausente/alterado");
  });
  it("ignora comandos desativados com //",()=>{
    const parsed=parseF4g(f4g("//"+raw),"1454786A.f4g");
    expect(parsed.piece.operations.filter(x=>x.type==="CHANNEL")).toHaveLength(0);
    expect(parsed.warnings.some(x=>x.includes("comentada"))).toBe(true);
    expect(buildFormat4ProfitH100(project,[parsed.piece]).programs).toHaveLength(1);
  });
  it("mantém bloqueado canal arbitrário sem prova de origem",()=>{
    const parsed=parseF4g(f4g(),"1454786A.f4g");
    const ch=parsed.piece.operations[0]!;
    const unsafe:CNCOperation={...ch,metadata:{source:"pdf"}};
    expect(validatedOriginalG231(unsafe)).toBeNull();
    expect(buildFormat4ProfitH100(project,[{...parsed.piece,operations:[unsafe]}]).blocked).toHaveLength(1);
  });
  it("não troca canal com expressões ou variante diferente por parâmetros presumidos",()=>{
    const parsed=parseF4g(f4g(),"1454786A.f4g");
    const ch=parsed.piece.operations[0]!;
    const expression:CNCOperation={...ch,metadata:{...ch.metadata,
      format4RawCommand:"G90G231T1004X(x/2)Y 555.01Z-8U7K856P7R3O0W1S0;20",
    }};
    expect(validatedOriginalG231(expression)).toBeNull();
  });
  it("um G231 ativo com fórmulas vira pendência explícita, nunca desaparece da exportação",()=>{
    const expr="G90G231T1004X(x/2)Y(11/2+242.5)Z-11U0K856P(253.5-242.5)O0W1S0;20";
    const parsed=parseF4g(f4g(expr),"1454787A.f4g");
    expect(parsed.piece.operations.some(x=>x.type==="CUSTOM" && x.metadata["format4UnsupportedCommand"]==="G231")).toBe(true);
    const exported=buildFormat4ProfitH100(project,[parsed.piece]);
    expect(exported.programs).toHaveLength(0);
    expect(exported.blocked[0]?.reason).toContain("CUSTOM");
  });
  it("lê furações originais G81 com espaço depois de Y, sem perder a operação",()=>{
    const cmd="G90G81D5;0X638.8Y 4.55Z-3F2000U0S6000";
    const parsed=parseF4g(f4g(cmd),"1454754A.f4g");
    const op=parsed.piece.operations[0]!;
    expect(op.type).toBe("BLIND_HOLE");
    expect(op.x).toBe(638.8);
    expect(op.y).toBe(4.55);
    expect(op.diameter).toBe(5);
    expect(op.depth).toBe(3);
    const exported=buildFormat4ProfitH100(project,[parsed.piece]);
    expect(exported.blocked).toEqual([]);
    expect(exported.programs[0]?.text).toContain("G90G81D5;0X638.8Y4.55Z-3");
  });
  it("diferencia furo cego válido de furo parcial, passante e face BOTTOM",()=>{
    const src=parseF4g(f4g(""),"test.f4g").piece;
    const op:CNCOperation={id:"f",pieceId:src.id,type:"BLIND_HOLE",face:"TOP",
      x:30,y:30,width:null,height:null,diameter:8,depth:10,angle:null,tool:null,metadata:{}};
    expect(explainF4gOperation(op,850,580,15)).toBeNull();
    expect(explainF4gOperation({...op,depth:15},850,580,15)).toContain("atravessa");
    expect(explainF4gOperation({...op,face:"BOTTOM"},850,580,15)).toContain("BOTTOM");
    expect(explainF4gOperation({...op,x:1},850,580,15)).toContain("borda");
    expect(buildFormat4ProfitH100(project,[{...src,operations:[op]}]).programs[0]?.text)
      .toContain("G90G81D8;0X30Y30Z-10");
  });
});
