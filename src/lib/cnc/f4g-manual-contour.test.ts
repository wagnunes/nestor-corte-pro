import { describe, expect, it } from "vitest";
import { switchF4gContourRole } from "./f4g-manual-contour";
import type { Piece } from "./types";

const piece = {
  id:"p1", code:"224035", width:365, height:2387, contour:null,
  operations:[{id:"o1", pieceId:"p1", type:"INNER_CUT", x:0,y:0,width:365,height:2387,diameter:null,depth:15,angle:0,face:"TOP",tool:null,
    metadata:{source:"f4g",points:"0,0 365,0 365,2387 0,2387"}}],
} as unknown as Piece;

describe("alteração manual de contornos F4G",()=>{
  it("converte recorte interno em contorno real sem criar outra operação",()=>{
    const change=switchF4gContourRole(piece,"o1","OUTER_CUT");
    expect(change.contour).toHaveLength(4);
    expect(change.operations?.length).toBe(1);
    expect(change.operations?.[0]).toMatchObject({type:"OUTER_CUT",metadata:{contour:true,manualOuter:true}});
    const reversed=switchF4gContourRole({...piece,...change},"o1","INNER_CUT");
    expect(reversed.contour).toBeNull();
    expect(reversed.operations?.[0]?.type).toBe("INNER_CUT");
  });
  it("recusa contorno que excede dimensões físicas",()=>{
    const wrong={...piece,operations:[{...piece.operations[0]!,metadata:{source:"f4g",points:"-10,0 365,0 365,2387 0,2387"}}]};
    expect(()=>switchF4gContourRole(wrong,"o1","OUTER_CUT")).toThrow(/excede/);
  });
  it("impede edição de outros importadores",()=>{
    const wrong={...piece,operations:[{...piece.operations[0]!,metadata:{source:"rhex",points:"0,0 365,0 365,2387 0,2387"}}]};
    expect(()=>switchF4gContourRole(wrong,"o1","OUTER_CUT")).toThrow();
  });
});
