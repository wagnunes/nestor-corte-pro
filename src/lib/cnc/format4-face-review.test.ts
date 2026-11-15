import {describe,expect,it} from "vitest";
import {defaultProject} from "./demo";
import type {CNCOperation,Piece} from "./types";
import {applyF4gFaceDecisions,f4gFaceKey,f4gFaceReviewStats,f4gUnknownFaceCandidates} from "./format4-face-review";
import {format4NestorChannelPreflight} from "./format4-channel-preflight";
import {buildFormat4ProfitH100} from "./format4-f4g";

const hole=(face:CNCOperation["face"]="unknown"):CNCOperation=>({
  id:"hole-1",pieceId:"pc-1",type:"BLIND_HOLE",face,
  x:30,y:30,diameter:8,depth:9,width:null,height:null,angle:null,tool:null,metadata:{},
});
const piece=(ops:CNCOperation[]=[hole()]):Piece=>({
  id:"pc-1",code:"6078",name:"Peça",material:"MDF",width:795,height:360.5,thickness:18,quantity:1,
  grainDirection:"none",rotationLocked:false,edgeBanding:{top:false,bottom:false,left:false,right:false},
  face:"unknown",origin:{file:"teste",line:1,jsonPath:null},operations:ops,
});
describe("revisão manual de faces para F4Integrate",()=>{
  it("não transforma face desconhecida em TOP sem confirmação",()=>{
    const pieces=[piece()];
    const result=buildFormat4ProfitH100(defaultProject(),pieces);
    expect(result.programs).toHaveLength(1);
    expect(result.ignoredFaceAHoles?.[0]?.reason).toBe("FACE_NAO_CONFIRMADA");
    expect(result.programs[0]?.text).not.toContain("G90G81");
    expect(f4gFaceReviewStats(pieces,{})).toMatchObject({total:1,pending:1,top:0});
    expect(applyF4gFaceDecisions(pieces,{})).toEqual(pieces);
  });
  it("confirma TOP apenas no clone usado nesta exportação",()=>{
    const original=piece();
    const reviewed=applyF4gFaceDecisions([original],{[f4gFaceKey(original,original.operations[0]!)]: "TOP"});
    expect(original.operations[0]?.face).toBe("unknown");
    expect(reviewed[0]?.operations[0]?.face).toBe("TOP");
    expect(reviewed[0]?.operations[0]?.metadata["f4gFaceDecision"]).toBe("TOP");
    const f4g=buildFormat4ProfitH100(defaultProject(),reviewed);
    expect(f4g.programs).toHaveLength(1);
    expect(f4g.programs[0]?.text).toContain("G90G81D8;0X30Y30Z-9");
  });
  it("impede reutilização da escolha após alterar geometria",()=>{
    const p=piece();
    const d={[f4gFaceKey(p,p.operations[0]!)]: "TOP" as const};
    expect(applyF4gFaceDecisions([{...p,operations:[{...hole(),x:31}]}],d)[0]?.operations[0]?.face).toBe("unknown");
    expect(applyF4gFaceDecisions([{...p,width:800}],d)[0]?.operations[0]?.face).toBe("unknown");
  });
  it("confirma BOTTOM como informação, mas ignora a furação na exportação F4G",()=>{
    const p=piece();
    const decisions={[f4gFaceKey(p,p.operations[0]!)]: "BOTTOM" as const};
    const reviewed=applyF4gFaceDecisions([p],decisions);
    expect(reviewed[0]?.operations[0]?.face).toBe("BOTTOM");
    const result=buildFormat4ProfitH100(defaultProject(),reviewed);
    expect(result.blocked).toHaveLength(0);
    expect(result.programs).toHaveLength(1);
    expect(result.ignoredFaceAHoles?.[0]?.reason).toBe("FACE_B");
    expect(result.programs[0]?.text).not.toContain("G90G81");
  });
  it("revisa apenas o furo escolhido entre operações da mesma peça",()=>{
    const p=piece([hole(),{...hole(),id:"hole-2",x:40}]);
    const reviewed=applyF4gFaceDecisions([p],{[f4gFaceKey(p,p.operations[1]!)]: "TOP"});
    expect(reviewed[0]?.operations.map(op=>op.face)).toEqual(["unknown","TOP"]);
    expect(f4gUnknownFaceCandidates([p])).toHaveLength(2);
  });
});
describe("pré-análise conservadora de canais do Nestor",()=>{
  const channel: CNCOperation={
    id:"channel-1",pieceId:"pc-1",type:"CHANNEL",face:"TOP",angle:0,
    x:10,y:20,width:450,height:7,diameter:7,depth:5,tool:null,metadata:{source:"promob"},
  };
  it("marca como candidato geométrico, sem produzir G231",()=>{
    const p=piece([channel]);
    expect(format4NestorChannelPreflight([p])[0]?.status).toBe("CANDIDATO_GEOMETRICO");
    expect(buildFormat4ProfitH100(defaultProject(),[p]).programs).toHaveLength(0);
  });
  it("separa geometria do diâmetro de fresa; não recomenda face/profundidade inválida",()=>{
    expect(format4NestorChannelPreflight([piece([{...channel,diameter:null}])])[0]).toMatchObject({
      status:"CANDIDATO_GEOMETRICO",channelWidthMm:7,toolDiameterMm:null,axis:"X",
    });
    expect(format4NestorChannelPreflight([piece([{...channel,diameter:6}])])[0]?.status)
      .toBe("CANDIDATO_GEOMETRICO");
    expect(format4NestorChannelPreflight([piece([{...channel,diameter:8}])])[0]?.status)
      .toBe("REVISAR_FERRAMENTA");
    for(const op of [
      {...channel,face:"unknown" as const},
      {...channel,depth:18},
      {...channel,angle:90},
    ]){
      expect(format4NestorChannelPreflight([piece([op])])[0]?.status).toBe("REVISAR_GEOMETRIA");
    }
  });
});
