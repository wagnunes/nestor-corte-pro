import { createFileRoute } from "@tanstack/react-router";
import { Copy } from "lucide-react";
import type { GraphicTool, GraphicArrangeMode } from "@/lib/cnc/piece-graphic-editor";
import { makeGraphicOperation, transformGraphicOperations,
  arrangeGraphicOperations, repeatGraphicOperation, mirrorGraphicOperations } from "@/lib/cnc/piece-graphic-editor";
import { applyOperationPattern, createOperationPattern, mergeOperationPatternLibrary,
  parseOperationPatternLibrary, serializeOperationPatternLibrary,
  type OperationPattern } from "@/lib/cnc/operation-pattern-library";
import { supabase } from "@/integrations/supabase/client";
import type { Piece } from "@/lib/cnc/types";
import { hasParametricAnchors, resizePieceWithParametricAnchors,
  setParametricAnchors, type AnchorX, type AnchorY } from "@/lib/cnc/piece-parametric-anchors";
import { assemblyAxis, countAssemblyDependents,
  moveAssemblyReference as previewAssemblyMove, readAssemblyLink,
  type AssemblyKind } from "@/lib/cnc/piece-assembly-links";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useCnc } from "@/lib/cnc/store";
import { duplicatePiece } from "@/lib/cnc/duplicate-piece";
import { generatePieceDxf } from "@/lib/cnc/dxf";
import { downloadBlob } from "@/lib/cnc/exporters";
import { fmt } from "@/lib/cnc/geometry";
import { switchF4gContourRole } from "@/lib/cnc/f4g-manual-contour";
import {resolveF4gCustomPiece} from "@/lib/cnc/format4-custom-resolution";
import {
  BandingRotationPanel,
  HingePanel,
  Inspector,
  OperationsPanel,
  PieceViewer,
} from "@/components/cnc/PieceEditor";

export const Route = createFileRoute("/_authenticated/pecas_/editar/$pieceId")({
  validateSearch:(search:Record<string,unknown>)=>({
    operationId:typeof search["operationId"]==="string"?search["operationId"]:undefined,
  }),
  head: () => ({
    meta: [
      { title: "Editor de peça — CNC NEST PRO" },
      { name: "description", content: "Edite dimensões, fitas, rotação, dobradiças e operações CNC de uma peça." },
      { property: "og:title", content: "Editor de peça — CNC NEST PRO" },
      { property: "og:description", content: "Editor de peça em janela separada." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PieceEditorPage,
});

function PieceEditorPage() {
  const { pieceId } = Route.useParams();
  const {operationId:requestedOperationId}=Route.useSearch();
  const { pieces, addPiece, updatePiece, updateOperation, addOperationToMatchingPieces,
    addOperationsToMatchingPieces, removeOperation, removePiece, canUndo, undo,
    associateAssemblyOperations, moveAssemblyReference, unlinkAssemblyOperations } = useCnc();
  const navigate = Route.useNavigate();
  const piece = pieces.find((p) => p.id === pieceId) ?? null;

  const [waiting, setWaiting] = useState(true);
  // Seleção apenas visual; não altera a operação nem seus dados de fabricação.
  const [selectedOperationId, setSelectedOperationId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [graphicMode, setGraphicMode] = useState<GraphicTool>("pan");
  const [graphicSnap, setGraphicSnap] = useState(true);
  const [graphicGrid32, setGraphicGrid32] = useState(false);
  const [graphicDiameter, setGraphicDiameter] = useState(5);
  const [graphicLength, setGraphicLength] = useState(100);
  const [graphicWidth, setGraphicWidth] = useState(6);
  const [graphicDepth, setGraphicDepth] = useState(5);
  const [graphicFace, setGraphicFace] = useState<"TOP"|"BOTTOM">("TOP");
  const [duplicateDx, setDuplicateDx] = useState(32);
  const [duplicateDy, setDuplicateDy] = useState(0);
  const [precisionDx, setPrecisionDx] = useState(0);
  const [precisionDy, setPrecisionDy] = useState(0);
  const [repeatCopies, setRepeatCopies] = useState(4);
  const [repeatStepX, setRepeatStepX] = useState(0);
  const [repeatStepY, setRepeatStepY] = useState(32);
  const [mirrorCopies, setMirrorCopies] = useState(false);
  const [libraryKey, setLibraryKey] = useState<string | null>(null);
  const [library, setLibrary] = useState<OperationPattern[]>([]);
  const [libraryName, setLibraryName] = useState("");
  const [selectedPatternId, setSelectedPatternId] = useState("");
  const [patternX, setPatternX] = useState(37);
  const [patternY, setPatternY] = useState(32);
  const [anchorX, setAnchorX] = useState<AnchorX>("right");
  const [anchorY, setAnchorY] = useState<AnchorY>("bottom");
  const [newWidth, setNewWidth] = useState<number>(0);
  const [newHeight, setNewHeight] = useState<number>(0);
  const [assemblySourceId,setAssemblySourceId]=useState("");
  const [assemblyKind,setAssemblyKind]=useState<AssemblyKind>("shelf");
  const [assemblyPosition,setAssemblyPosition]=useState(200);
  const sameModulePieces=useMemo(()=>pieces.filter(other=>{
    if(!piece||other.quantity!==1)return false;
    if(other.id===piece.id)return !!piece.assemblyReference;
    return (other.module?.number??"").trim()===(piece.module?.number??"").trim();
  }),[pieces,piece]);
  const assemblySource=pieces.find(p=>p.id===assemblySourceId)??null;
  const assemblyDependents=assemblySource?countAssemblyDependents(pieces,assemblySource.id):0;
  const assemblyPreview=useMemo(()=>assemblySource?.assemblyReference
    ? previewAssemblyMove(pieces,assemblySource.id,assemblyPosition)
    : null,[pieces,assemblySourceId,assemblyPosition]);
  const assemblyLinksHere=piece?.operations.filter(op=>readAssemblyLink(op)!==null)??[];
  useEffect(()=>{
    setAssemblySourceId(piece?.assemblyReference?piece.id:"");
  },[pieceId]);
  useEffect(()=>{
    const ref=pieces.find(p=>p.id===assemblySourceId)?.assemblyReference;
    setAssemblyKind(ref?.kind??"shelf");
    setAssemblyPosition(ref?.positionMm??200);
  // A cota é editável; não restaurar a referência enquanto o operador digita.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[assemblySourceId]);
  useEffect(()=>{
    setNewWidth(piece?.width??0);
    setNewHeight(piece?.height??0);
  },[pieceId,piece?.width,piece?.height]);
  const resizePreview=useMemo(()=>piece
    ? resizePieceWithParametricAnchors(piece,newWidth,newHeight)
    : null,[piece,newWidth,newHeight]);
  const selectGraphic = (ids:string[]) => {
    setSelectedIds(ids);
    setSelectedOperationId(ids.length ? ids[ids.length - 1]! : null);
  };
  const highlightedOperationId = piece?.operations.some((op) => op.id === selectedOperationId)
    ? selectedOperationId : null;

  const setSelectedAnchors = (attach:boolean) => {
    if(!piece)return;
    const result=setParametricAnchors(piece,selectedIds,attach?{x:anchorX,y:anchorY}:null);
    if(result.error){toast.error(result.error);return;}
    if(result.operations===piece.operations){toast.info("Os vínculos já estão configurados.");return;}
    updatePiece(piece.id,{operations:result.operations});
    toast.success(attach?"Usinagens vinculadas à referência escolhida.":"Vínculos removidos; posições preservadas.");
  };
  const applyParametricResize = () => {
    if(!piece)return;
    const result=resizePieceWithParametricAnchors(piece,newWidth,newHeight);
    if(result.error){toast.error(result.error);return;}
    if(result.piece===piece){toast.info("Não houve alteração de dimensões.");return;}
    if(!window.confirm(
      "Alterar a peça para "+newWidth+" × "+newHeight+" mm e atualizar "+result.changed+
      " posição(ões) vinculada(s)? Confirme os furos, rasgos e o nesting antes de fabricar."
    ))return;
    updatePiece(piece.id,{
      width:result.piece.width,height:result.piece.height,operations:result.piece.operations,
    });
    toast.success("Dimensões aplicadas e usinagens paramétricas recalculadas. Reprocesse o nesting.");
  };
  const changeInspector = (patch:Partial<Piece>) => {
    if(!piece)return;
    if((Object.prototype.hasOwnProperty.call(patch,"width") ||
        Object.prototype.hasOwnProperty.call(patch,"height")) &&
        hasParametricAnchors(piece)){
      toast.error("Esta peça tem vínculos paramétricos. Use o painel de redimensionamento paramétrico para conferir todas as operações.");
      return;
    }
    updatePiece(piece.id,patch);
  };
  const linkSelectedAssembly = () => {
    if(!piece||!assemblySource)return;
    if(!piece.module?.number && !assemblySource.module?.number &&
       !window.confirm("Os arquivos não informam módulo. Confirma que as peças pertencem ao mesmo móvel, usam os mesmos eixos locais e que a cota digitada foi medida na lateral?"))return;
    const result=associateAssemblyOperations(assemblySource.id,piece.id,selectedIds,assemblyKind,assemblyPosition);
    if(result.error){toast.error(result.error);return;}
    toast.success(result.changedOperations
      ? result.changedOperations+" furo(s) vinculado(s). Nenhuma posição foi alterada."
      : "Estes furos já estão vinculados à referência.");
  };
  const unlinkSelectedAssembly = () => {
    if(!piece)return;
    const result=unlinkAssemblyOperations(piece.id,selectedIds);
    if(result.error){toast.error(result.error);return;}
    toast.success(result.changedOperations
      ? result.changedOperations+" vínculo(s) removido(s) sem mover os furos."
      : "Não havia vínculos na seleção.");
  };
  const synchronizeAssembly = () => {
    if(!assemblySource||!assemblySource.assemblyReference)return;
    const preview=previewAssemblyMove(pieces,assemblySource.id,assemblyPosition);
    if(preview.error){toast.error(preview.error);return;}
    if(!preview.changedOperations){toast.info("A referência já está nesta posição.");return;}
    if(!window.confirm(
      "Mover a referência "+assemblySource.code+" para "+assemblyPosition+" mm e atualizar "+
      preview.changedOperations+" furo(s) em "+preview.affectedPieces+
      " peça(s)? Confirme as origens X/Y e a fixação antes de fabricar."
    ))return;
    const result=moveAssemblyReference(assemblySource.id,assemblyPosition);
    if(result.error){toast.error(result.error);return;}
    toast.success("Cota atualizada em "+result.affectedPieces+" peça(s). Reprocesse o nesting e revise os programas CNC.");
  };
  const moveSelected = (ids:string[], dx:number, dy:number) => {
    if (!piece) return;
    const result=transformGraphicOperations(piece,ids,dx,dy);
    if (result.error) { toast.error(result.error); return; }
    if (result.operations===piece.operations) return;
    updatePiece(piece.id,{operations:result.operations});
    toast.success(ids.length+" operação(ões) movida(s). Reprocesse o nesting.");
  };
  const duplicateSelected = () => {
    if (!piece) return;
    const result=transformGraphicOperations(piece,selectedIds,duplicateDx,duplicateDy,true);
    if (result.error) { toast.error(result.error); return; }
    const created=result.operations.slice(piece.operations.length);
    updatePiece(piece.id,{operations:result.operations});
    selectGraphic(created.map(op=>op.id));
    toast.success(created.length+" operação(ões) duplicada(s). Reprocesse o nesting.");
  };
  const arrangeSelected = (mode: GraphicArrangeMode) => {
    if (!piece) return;
    const result=arrangeGraphicOperations(piece,selectedIds,mode);
    if (result.error) { toast.error(result.error); return; }
    if (result.operations===piece.operations) { toast.info("As operações já estão na posição solicitada."); return; }
    updatePiece(piece.id,{operations:result.operations});
    toast.success("Posições atualizadas com precisão. Reprocesse o nesting.");
  };
  const repeatSelected = () => {
    if (!piece || selectedIds.length!==1) return;
    const result=repeatGraphicOperation(piece,selectedIds[0]!,repeatCopies,repeatStepX,repeatStepY);
    if (result.error) { toast.error(result.error); return; }
    const created=result.operations.slice(piece.operations.length);
    if (!created.length) return;
    updatePiece(piece.id,{operations:result.operations});
    selectGraphic(created.map(op=>op.id));
    toast.success(created.length+" cópia(s) criadas com o passo informado. Reprocesse o nesting.");
  };
  const mirrorSelected = (axis:"x"|"y") => {
    if (!piece) return;
    const result=mirrorGraphicOperations(piece,selectedIds,axis,mirrorCopies);
    if (result.error){toast.error(result.error);return;}
    if (result.operations===piece.operations){toast.info("As operações já estão simétricas.");return;}
    const created=result.operations.slice(piece.operations.length);
    updatePiece(piece.id,{operations:result.operations});
    if(mirrorCopies)selectGraphic(created.map(op=>op.id));
    toast.success("Espelhamento "+axis.toUpperCase()+" aplicado. Reprocesse o nesting.");
  };

  /** Biblioteca local compartilhada entre projetos do mesmo usuário/empresa,
   * sem gravar modelos em organizações ou contas diferentes do navegador. */
  const persistLibrary = (next:OperationPattern[]) => {
    if (!libraryKey){toast.error("Biblioteca indisponível. Confirme o login da empresa.");return false;}
    try{
      window.localStorage.setItem(libraryKey,serializeOperationPatternLibrary(next));
      setLibrary(next);
      return true;
    }catch(error){
      toast.error(error instanceof Error?error.message:"Não foi possível salvar a biblioteca neste navegador.");
      return false;
    }
  };
  const saveSelectedPattern = () => {
    if (!piece) return;
    const result=createOperationPattern(piece,selectedIds,libraryName);
    if (result.error||!result.pattern){toast.error(result.error??"Modelo inválido.");return;}
    try {
      const next=mergeOperationPatternLibrary(library,[result.pattern]);
      if(persistLibrary(next)){
        setSelectedPatternId(result.pattern.id);
        setLibraryName("");
        toast.success("Modelo salvo neste navegador. Exporte o JSON para utilizá-lo em outro computador.");
      }
    }catch(error){toast.error(error instanceof Error?error.message:"Não foi possível salvar o modelo.");}
  };
  const applySelectedPattern = () => {
    if(!piece)return;
    const pattern=library.find(item=>item.id===selectedPatternId);
    if(!pattern){toast.error("Selecione um modelo da biblioteca.");return;}
    const result=applyOperationPattern(piece,pattern,{x:patternX,y:patternY});
    if(result.error){toast.error(result.error);return;}
    const created=result.operations.slice(piece.operations.length);
    updatePiece(piece.id,{operations:result.operations});
    selectGraphic(created.map(op=>op.id));
    toast.success("Modelo aplicado. Revise as usinagens e reprocesse o nesting.");
  };
  const removeSelectedPattern = () => {
    if(!selectedPatternId)return;
    const pattern=library.find(item=>item.id===selectedPatternId);
    if(!pattern || !window.confirm("Excluir o modelo "+pattern.name+" desta biblioteca local?"))return;
    if(persistLibrary(library.filter(item=>item.id!==selectedPatternId)))setSelectedPatternId("");
  };
  const exportPatternLibrary = () => {
    try{
      if(!library.length){toast.error("Não há modelos para exportar.");return;}
      downloadBlob(serializeOperationPatternLibrary(library),"NESTOR_BIBLIOTECA_USINAGENS.json","application/json");
    }catch(error){toast.error(error instanceof Error?error.message:"Erro ao exportar biblioteca.");}
  };
  const importPatternLibrary = async(file:File|null) => {
    if(!file)return;
    try{
      if(file.size>800_000)throw new Error("O arquivo ultrapassa o limite de 800 KB.");
      const imported=parseOperationPatternLibrary(await file.text());
      const merged=mergeOperationPatternLibrary(library,imported);
      if(persistLibrary(merged))toast.success(imported.length+" modelo(s) importado(s) para esta biblioteca.");
    }catch(error){toast.error(error instanceof Error?error.message:"Arquivo de modelos inválido.");}
  };
  const insertGraphically = (kind:"hole"|"slot", at:{x:number;y:number}) => {
    if (!piece) return;
    const result=makeGraphicOperation(piece,kind,at,{
      diameter:graphicDiameter,length:graphicLength,slotWidth:graphicWidth,
      depth:graphicDepth,face:graphicFace,
    });
    if (result.error || !result.operation) {toast.error(result.error??"Usinagem inválida");return;}
    addOperationToMatchingPieces(piece.id,result.operation,"selected");
    toast.success("Usinagem inserida na peça. Reprocesse o nesting.");
  };

  const duplicateCurrentPiece = () => {
    if (!piece) return;
    try {
      const copied = duplicatePiece(piece, pieces);
      addPiece(copied);
      setSelectedOperationId(null);
      toast.success(`Peça ${copied.code} duplicada com ${copied.operations.length} operação(ões). Reprocesse o nesting antes de fabricar.`);
      void navigate({ to: "/pecas/editar/$pieceId", params: { pieceId: copied.id }, search: { operationId: undefined } });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível duplicar a peça.");
    }
  };

  useEffect(()=>{
    let alive=true;
    void (async()=>{
      try{
        const {data:auth,error:authError}=await supabase.auth.getUser();
        if(authError||!auth.user)throw new Error("Faça login para acessar a biblioteca.");
        const {data:org,error:orgError}=await supabase.rpc("user_org_id");
        if(orgError||!org)throw new Error("Não foi possível identificar a empresa.");
        const key="nestor:operation-patterns:v1:"+auth.user.id+":"+org;
        const raw=window.localStorage.getItem(key);
        const items=raw?parseOperationPatternLibrary(raw):[];
        if(alive){
          setLibraryKey(key);setLibrary(items);
          setSelectedPatternId(items[0]?.id??"");
        }
      }catch(error){
        if(alive)toast.error(error instanceof Error?error.message:"Falha ao carregar a biblioteca local.");
      }
    })();
    return ()=>{alive=false;};
  },[]);
  useEffect(() => {
    selectGraphic(requestedOperationId?[requestedOperationId]:[]);
    setGraphicMode("pan");
  // A troca de peça redefine a seleção sem herdar operações de outro projeto.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[pieceId,requestedOperationId]);
  useEffect(()=>{
    if(!highlightedOperationId)return;
    // Lista lateral tem rolagem própria; destacar também centraliza o cartão.
    const id=window.setTimeout(()=>{
      const node=[...document.querySelectorAll("[data-active-operation]")]
        .find(el=>el.getAttribute("data-active-operation")===highlightedOperationId);
      node?.scrollIntoView({block:"center",behavior:"smooth"});
    },200);
    return ()=>window.clearTimeout(id);
  },[highlightedOperationId]);
  useEffect(() => {
    const t = setTimeout(() => setWaiting(false), 5500);
    return () => clearTimeout(t);
  }, []);

  if (!piece) {
    if (waiting) {
      return (
        <div className="app-workbench min-h-screen p-6">
          <p className="panel p-4 text-sm text-muted-foreground">Carregando peça…</p>
        </div>
      );
    }
    return (
      <div className="app-workbench min-h-screen p-6">
        <p className="panel p-4 text-sm text-muted-foreground">
          Peça não encontrada. Abra o editor pelo botão Editar (Peças) ou com dois cliques na peça (Nesting), mantendo a janela principal aberta.
        </p>
      </div>
    );
  }

  return (
    <div className="app-workbench piece-editor-page min-h-screen bg-background p-3 lg:flex lg:h-dvh lg:min-h-0 lg:flex-col lg:overflow-hidden lg:p-4">
      <header className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-2 lg:mb-4">
        <div>
          <p className="tech-label">Editor de peça</p>
          <h1 className="text-lg font-semibold">
            {piece.code} — {piece.name}
          </h1>
          <p className="text-xs text-muted-foreground num">
            {fmt(piece.width)} × {fmt(piece.height)} mm · {piece.material}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={duplicateCurrentPiece}
            title="Criar uma nova peça com as mesmas medidas, fitas, contorno, furações e usinagens"
            className="inline-flex items-center gap-1.5 rounded border border-accent bg-accent/10 px-3 py-1.5 text-xs font-semibold text-accent hover:bg-accent/20"
          >
            <Copy className="h-3.5 w-3.5" />Duplicar peça
          </button>
          <button type="button" disabled={!canUndo} onClick={undo}
            className="rounded border border-border bg-card px-3 py-1.5 text-xs hover:bg-secondary disabled:opacity-40">
            Desfazer última edição
          </button>
          <button
            onClick={() => downloadBlob(generatePieceDxf(piece), `PECA_${piece.code}.dxf`, "application/dxf")}
            className="rounded border border-border bg-card px-3 py-1.5 text-xs hover:bg-secondary"
          >
            Exportar DXF da peça
          </button>
        </div>
      </header>
      <div className="panel mb-3 shrink-0 space-y-2 p-2" aria-label="Ferramentas de edição gráfica">
        <div className="flex flex-wrap items-center gap-2">
          <span className="tech-label">Editor gráfico</span>
          {([
            ["pan","Navegar"],
            ["select","Selecionar / mover"],
            ["hole","+ Furo no desenho"],
            ["slot","+ Rasgo no desenho"],
          ] as const).map(([mode,label])=>(
            <button type="button" key={mode} aria-pressed={graphicMode===mode}
              onClick={()=>setGraphicMode(mode)}
              className={graphicMode===mode
                ? "rounded border border-info bg-info/15 px-2 py-1 text-xs font-semibold text-info"
                : "rounded border border-border bg-card px-2 py-1 text-xs hover:bg-secondary"}>
              {label}
            </button>
          ))}
          <label className="flex items-center gap-1 text-xs">
            <input type="checkbox" checked={graphicSnap} onChange={e=>setGraphicSnap(e.target.checked)} />
            Snap
          </label>
          <label className="flex items-center gap-1 text-xs">
            <input type="checkbox" checked={graphicGrid32} onChange={e=>setGraphicGrid32(e.target.checked)} />
            Malha 32 mm
          </label>
          <span className="text-[11px] text-muted-foreground">Shift seleciona vários · Alt permite mover a vista</span>
        </div>
        {(graphicMode==="hole" || graphicMode==="slot") && (
          <div className="flex flex-wrap items-center gap-2">
            {graphicMode==="hole" ? (
              <label className="text-xs">Diâmetro (mm)
                <input aria-label="Diâmetro gráfico em milímetros" type="number" min="0.1" step="0.1"
                  value={graphicDiameter} onChange={e=>setGraphicDiameter(Number(e.target.value))}
                  className="ml-1 w-20 rounded border border-input bg-background p-1" />
              </label>
            ) : <>
              <label className="text-xs">Comprimento (mm)
                <input aria-label="Comprimento gráfico em milímetros" type="number" min="0.1" step="0.1"
                  value={graphicLength} onChange={e=>setGraphicLength(Number(e.target.value))}
                  className="ml-1 w-20 rounded border border-input bg-background p-1" />
              </label>
              <label className="text-xs">Largura (mm)
                <input aria-label="Largura gráfica em milímetros" type="number" min="0.1" step="0.1"
                  value={graphicWidth} onChange={e=>setGraphicWidth(Number(e.target.value))}
                  className="ml-1 w-20 rounded border border-input bg-background p-1" />
              </label>
            </>}
            <label className="text-xs">Profundidade (mm)
              <input aria-label="Profundidade gráfica em milímetros" type="number" min="0.1" step="0.1"
                value={graphicDepth} onChange={e=>setGraphicDepth(Number(e.target.value))}
                className="ml-1 w-20 rounded border border-input bg-background p-1" />
            </label>
            <label className="text-xs">Face
              <select aria-label="Face da operação gráfica" value={graphicFace}
                onChange={e=>setGraphicFace(e.target.value as "TOP"|"BOTTOM")}
                className="ml-1 rounded border border-input bg-background p-1">
                <option value="TOP">Superior</option><option value="BOTTOM">Inferior</option>
              </select>
            </label>
            {graphicFace==="BOTTOM" && <span className="text-xs text-warning">Face B: revisar o programa CNC antes da fabricação.</span>}
            <span className="text-xs text-muted-foreground">Clique no desenho para inserir; profundidade menor que a espessura.</span>
          </div>
        )}
        {selectedIds.length>0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2">
            <span className="text-xs font-semibold">{selectedIds.length} operação(ões) selecionada(s)</span>
            <label className="text-xs">Deslocamento X (mm)
              <input aria-label="Duplicar deslocamento X" type="number" step="0.01"
                value={duplicateDx} onChange={e=>setDuplicateDx(Number(e.target.value))}
                className="ml-1 w-20 rounded border border-input bg-background p-1" />
            </label>
            <label className="text-xs">Deslocamento Y (mm)
              <input aria-label="Duplicar deslocamento Y" type="number" step="0.01"
                value={duplicateDy} onChange={e=>setDuplicateDy(Number(e.target.value))}
                className="ml-1 w-20 rounded border border-input bg-background p-1" />
            </label>
            <button type="button" onClick={duplicateSelected}
              className="rounded border border-info bg-info/10 px-2 py-1 text-xs font-semibold text-info">
              Duplicar seleção
            </button>
            <label className="flex items-center gap-1 text-xs">
              <input type="checkbox" checked={mirrorCopies} onChange={e=>setMirrorCopies(e.target.checked)}/>
              Criar cópias espelhadas
            </label>
            <button type="button" onClick={()=>mirrorSelected("x")}
              className="rounded border border-border bg-card px-2 py-1 text-xs hover:bg-secondary"
              title="Espelhar horizontalmente em relação ao centro da peça (X)">
              Espelhar X
            </button>
            <button type="button" onClick={()=>mirrorSelected("y")}
              className="rounded border border-border bg-card px-2 py-1 text-xs hover:bg-secondary"
              title="Espelhar verticalmente em relação ao centro da peça (Y)">
              Espelhar Y
            </button>
            <button type="button" onClick={()=>selectGraphic([])}
              className="rounded border border-border px-2 py-1 text-xs">Limpar seleção</button>
          </div>
        )}
        {selectedIds.length>0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2"
            aria-label="Movimento preciso e organização de usinagens">
            <span className="text-xs font-semibold">Mover exatamente</span>
            <label className="text-xs">X (mm)
              <input aria-label="Movimento preciso X em milímetros" type="number" step="0.01"
                value={precisionDx} onChange={e=>setPrecisionDx(Number(e.target.value))}
                className="ml-1 w-20 rounded border border-input bg-background p-1" />
            </label>
            <label className="text-xs">Y (mm)
              <input aria-label="Movimento preciso Y em milímetros" type="number" step="0.01"
                value={precisionDy} onChange={e=>setPrecisionDy(Number(e.target.value))}
                className="ml-1 w-20 rounded border border-input bg-background p-1" />
            </label>
            <button type="button" onClick={()=>moveSelected(selectedIds,precisionDx,precisionDy)}
              disabled={precisionDx===0 && precisionDy===0}
              className="rounded border border-info bg-info/10 px-2 py-1 text-xs font-semibold text-info disabled:opacity-40">
              Mover seleção
            </button>
            {selectedIds.length>=2 && <>
              <button type="button" onClick={()=>arrangeSelected("align-x")}
                className="rounded border border-border bg-card px-2 py-1 text-xs hover:bg-secondary"
                title="Alinhar os centros no X da primeira operação selecionada">
                Alinhar X
              </button>
              <button type="button" onClick={()=>arrangeSelected("align-y")}
                className="rounded border border-border bg-card px-2 py-1 text-xs hover:bg-secondary"
                title="Alinhar os centros no Y da primeira operação selecionada">
                Alinhar Y
              </button>
            </>}
            {selectedIds.length>=3 && <>
              <button type="button" onClick={()=>arrangeSelected("distribute-x")}
                className="rounded border border-border bg-card px-2 py-1 text-xs hover:bg-secondary"
                title="Distribuir centros no eixo X com extremos preservados">
                Distribuir X
              </button>
              <button type="button" onClick={()=>arrangeSelected("distribute-y")}
                className="rounded border border-border bg-card px-2 py-1 text-xs hover:bg-secondary"
                title="Distribuir centros no eixo Y com extremos preservados">
                Distribuir Y
              </button>
            </>}
            <span className="text-[11px] text-muted-foreground">
              Alinhamento pela primeira seleção; distribuição preserva os extremos.
            </span>
          </div>
        )}
        {selectedIds.length===1 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2"
            aria-label="Padrão linear de usinagens">
            <span className="text-xs font-semibold">Padrão linear</span>
            <label className="text-xs">Cópias
              <input aria-label="Quantidade de cópias da furação ou rasgo" type="number"
                min="1" max="100" step="1" value={repeatCopies}
                onChange={e=>setRepeatCopies(Number(e.target.value))}
                className="ml-1 w-16 rounded border border-input bg-background p-1" />
            </label>
            <label className="text-xs">Passo X (mm)
              <input aria-label="Passo X do padrão linear" type="number" step="0.01"
                value={repeatStepX} onChange={e=>setRepeatStepX(Number(e.target.value))}
                className="ml-1 w-20 rounded border border-input bg-background p-1" />
            </label>
            <label className="text-xs">Passo Y (mm)
              <input aria-label="Passo Y do padrão linear" type="number" step="0.01"
                value={repeatStepY} onChange={e=>setRepeatStepY(Number(e.target.value))}
                className="ml-1 w-20 rounded border border-input bg-background p-1" />
            </label>
            <button type="button" onClick={repeatSelected}
              className="rounded border border-info bg-info/10 px-2 py-1 text-xs font-semibold text-info">
              Criar cópias
            </button>
            <span className="text-[11px] text-muted-foreground">
              Exemplos: passo Y = 32 mm para uma linha de furos; o original permanece.
            </span>
          </div>
        )}
      </div>
      <details className="panel mb-3 shrink-0 p-2" aria-label="Biblioteca de usinagens reutilizáveis">
        <summary className="cursor-pointer text-xs font-semibold">
          Biblioteca de usinagens ({library.length} modelos)
        </summary>
        <div className="mt-2 flex flex-wrap items-end gap-2 border-t border-border pt-2">
          <label className="text-xs">Nome do conjunto
            <input aria-label="Nome do modelo de usinagens" maxLength={80}
              value={libraryName} onChange={e=>setLibraryName(e.target.value)}
              placeholder="Ex.: cavilhas 32 mm"
              className="ml-1 w-44 rounded border border-input bg-background p-1"/>
          </label>
          <button type="button" disabled={!libraryKey||!selectedIds.length||!libraryName.trim()}
            onClick={saveSelectedPattern}
            className="rounded border border-info bg-info/10 px-2 py-1 text-xs font-semibold text-info disabled:opacity-40">
            Salvar operações selecionadas
          </button>
          <label className="text-xs">Modelo salvo
            <select aria-label="Escolher modelo de usinagens" value={selectedPatternId}
              onChange={e=>setSelectedPatternId(e.target.value)}
              className="ml-1 max-w-52 rounded border border-input bg-background p-1">
              <option value="">Selecione</option>
              {library.map(pattern=><option value={pattern.id} key={pattern.id}>
                {pattern.name} ({pattern.operations.length} operações)
              </option>)}
            </select>
          </label>
          <label className="text-xs">Origem X (mm)
            <input aria-label="Origem X do modelo" type="number" step="0.01"
              value={patternX} onChange={e=>setPatternX(Number(e.target.value))}
              className="ml-1 w-20 rounded border border-input bg-background p-1"/>
          </label>
          <label className="text-xs">Origem Y (mm)
            <input aria-label="Origem Y do modelo" type="number" step="0.01"
              value={patternY} onChange={e=>setPatternY(Number(e.target.value))}
              className="ml-1 w-20 rounded border border-input bg-background p-1"/>
          </label>
          <button type="button" disabled={!selectedPatternId} onClick={applySelectedPattern}
            className="rounded border border-info bg-info/10 px-2 py-1 text-xs font-semibold text-info disabled:opacity-40">
            Aplicar na peça
          </button>
          <button type="button" disabled={!selectedPatternId} onClick={removeSelectedPattern}
            className="rounded border border-border bg-card px-2 py-1 text-xs disabled:opacity-40">
            Excluir modelo
          </button>
          <button type="button" disabled={!library.length} onClick={exportPatternLibrary}
            className="rounded border border-border bg-card px-2 py-1 text-xs disabled:opacity-40">
            Exportar JSON
          </button>
          <label className="cursor-pointer rounded border border-border bg-card px-2 py-1 text-xs">
            Importar JSON
            <input aria-label="Importar biblioteca JSON" type="file" accept=".json,application/json"
              className="sr-only" onChange={e=>{
                void importPatternLibrary(e.target.files?.[0]??null);
                e.target.value="";
              }}/>
          </label>
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">
          Modelos locais por usuário e empresa, disponíveis entre projetos neste navegador.
          Para outro computador, exporte e importe o JSON. Apenas usinagens simples
          são reutilizadas; ferramentas de máquina e comandos F4G não são transferidos.
        </p>
      </details>
      <details className="panel mb-3 shrink-0 p-2" aria-label="Gabaritos paramétricos de furos e rasgos">
        <summary className="cursor-pointer text-xs font-semibold">
          Gabaritos paramétricos — vínculos às bordas
          {piece.operations.some(op=>op.metadata["parametricAnchorX"]!=null) ? " · ativos" : ""}
        </summary>
        <div className="mt-2 flex flex-wrap items-end gap-2 border-t border-border pt-2">
          <label className="text-xs">Referência X
            <select aria-label="Referência paramétrica no eixo X" value={anchorX}
              onChange={e=>setAnchorX(e.target.value as AnchorX)}
              className="ml-1 rounded border border-input bg-background p-1">
              <option value="left">Esquerda</option>
              <option value="center">Centro X</option>
              <option value="right">Direita</option>
            </select>
          </label>
          <label className="text-xs">Referência Y
            <select aria-label="Referência paramétrica no eixo Y" value={anchorY}
              onChange={e=>setAnchorY(e.target.value as AnchorY)}
              className="ml-1 rounded border border-input bg-background p-1">
              <option value="bottom">Inferior</option>
              <option value="center">Centro Y</option>
              <option value="top">Superior</option>
            </select>
          </label>
          <button type="button" disabled={!selectedIds.length} onClick={()=>setSelectedAnchors(true)}
            className="rounded border border-info bg-info/10 px-2 py-1 text-xs font-semibold text-info disabled:opacity-40">
            Vincular seleção
          </button>
          <button type="button" disabled={!selectedIds.length} onClick={()=>setSelectedAnchors(false)}
            className="rounded border border-border px-2 py-1 text-xs disabled:opacity-40">
            Desvincular seleção
          </button>
          <span className="text-[11px] text-muted-foreground">
            Mantém a distância atual da operação à borda ou centro escolhido.
          </span>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-border pt-2">
          <span className="text-xs font-semibold">Redimensionar com pré-validação</span>
          <label className="text-xs">Comprimento X (mm)
            <input type="number" min="0.01" step="1" aria-label="Novo comprimento X paramétrico"
              value={newWidth} onChange={e=>setNewWidth(Number(e.target.value))}
              className="ml-1 w-24 rounded border border-input bg-background p-1"/>
          </label>
          <label className="text-xs">Largura Y (mm)
            <input type="number" min="0.01" step="1" aria-label="Nova largura Y paramétrica"
              value={newHeight} onChange={e=>setNewHeight(Number(e.target.value))}
              className="ml-1 w-24 rounded border border-input bg-background p-1"/>
          </label>
          <button type="button" onClick={applyParametricResize}
            disabled={!!resizePreview?.error || !resizePreview || resizePreview.piece===piece}
            className="rounded border border-info bg-info/10 px-2 py-1 text-xs font-semibold text-info disabled:opacity-40">
            Aplicar novo tamanho
          </button>
          {resizePreview?.error
            ? <span role="alert" className="text-xs text-destructive">{resizePreview.error}</span>
            : <span className="text-xs text-muted-foreground">
                {resizePreview?.changed??0} operação(ões) reposicionada(s); nenhuma usinagem é alterada até confirmar
              </span>}
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">
          Modifica apenas posições X/Y dos elementos vinculados, sem alterar diâmetros,
          profundidades, faces ou ferramentas. Contornos especiais e comandos importados
          exigem revisão técnica. Após redimensionar, confira o nesting e os programas CNC.
        </p>
      </details>
      <details className="panel mb-3 shrink-0 p-2" aria-label="Vínculos de montagem entre peças">
        <summary className="cursor-pointer text-xs font-semibold">
          Associação entre peças — prateleiras e divisórias
          {assemblyLinksHere.length>0 ? " · "+assemblyLinksHere.length+" furo(s) vinculado(s)" : ""}
        </summary>
        <p className="mt-2 text-xs text-muted-foreground">
          O arquivo de peças informa módulos, mas não uma posição 3D confiável.
          Informe a cota de montagem na lateral em milímetros: prateleira usa Y,
          divisória usa X. Confirme a orientação dos eixos antes de vincular.
        </p>
        <div className="mt-2 flex flex-wrap items-end gap-2 border-t border-border pt-2">
          <label className="text-xs">Peça de referência
            <select aria-label="Prateleira ou divisória de referência" value={assemblySourceId}
              onChange={e=>setAssemblySourceId(e.target.value)}
              className="ml-1 max-w-56 rounded border border-input bg-background p-1">
              <option value="">Selecione a peça</option>
              {sameModulePieces.map(p=><option key={p.id} value={p.id}>
                {p.code} · {p.name}{p.id===piece.id?" (referência desta peça)":""}
              </option>)}
            </select>
          </label>
          <label className="text-xs">Tipo
            <select aria-label="Tipo de associação entre peças" value={assemblyKind}
              disabled={!!assemblySource?.assemblyReference}
              onChange={e=>setAssemblyKind(e.target.value as AssemblyKind)}
              className="ml-1 rounded border border-input bg-background p-1">
              <option value="shelf">Prateleira (Y)</option>
              <option value="divider">Divisória (X)</option>
            </select>
          </label>
          <label className="text-xs">Cota {assemblyAxis(assemblyKind).toUpperCase()} (mm)
            <input type="number" min="0" step="0.01" aria-label="Cota de montagem em milímetros"
              value={assemblyPosition} onChange={e=>setAssemblyPosition(Number(e.target.value))}
              className="ml-1 w-24 rounded border border-input bg-background p-1"/>
          </label>
          <button type="button"
            disabled={!assemblySource||assemblySource.id===piece.id||!selectedIds.length}
            onClick={linkSelectedAssembly}
            className="rounded border border-info bg-info/10 px-2 py-1 text-xs font-semibold text-info disabled:opacity-40">
            Vincular furos selecionados
          </button>
          <button type="button" disabled={!selectedIds.length}
            onClick={unlinkSelectedAssembly}
            className="rounded border border-border px-2 py-1 text-xs disabled:opacity-40">
            Desvincular furos
          </button>
          <span className="text-xs text-muted-foreground">
            {assemblyDependents} furo(s) associado(s) à referência escolhida
          </span>
        </div>
        {assemblySource?.assemblyReference && (
          <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-border pt-2">
            <button type="button" onClick={synchronizeAssembly}
              disabled={!!assemblyPreview?.error || !assemblyPreview?.changedOperations}
              className="rounded border border-info bg-info/10 px-2 py-1 text-xs font-semibold text-info disabled:opacity-40">
              Atualizar cota e sincronizar todas as laterais
            </button>
            {assemblyPreview?.error
              ? <span role="alert" className="text-xs text-destructive">{assemblyPreview.error}</span>
              : <span className="text-xs text-muted-foreground">
                  {assemblyPreview?.changedOperations??0} furo(s) em {assemblyPreview?.affectedPieces??0} peça(s);
                  alterações apenas após confirmação
                </span>}
          </div>
        )}
        {assemblyLinksHere.length>0 &&
          <p className="mt-2 text-xs text-muted-foreground">
            Vínculos desta peça: {assemblyLinksHere.map(op=>{
              const link=readAssemblyLink(op)!;
              const source=pieces.find(p=>p.id===link.sourceId);
              return op.id+" → "+(source?.code??"origem ausente")+" ("+link.axis.toUpperCase()+", offset "+
                link.offsetMm+" mm)";
            }).join("; ")}
          </p>}
        <p className="mt-2 text-[11px] text-muted-foreground">
          Não gera ferragens ou furos automaticamente: vincula somente os furos já selecionados.
          Para duas laterais, vincule os furos de cada uma à mesma referência.
          Não altera face, Ø3 mm, profundidade nem exportadores. Revise o sentido dos eixos e a usinagem na CNC.
        </p>
      </details>
      <div className="piece-editor-workspace grid min-w-0 gap-3 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_minmax(320px,380px)] xl:grid-cols-[minmax(0,1fr)_420px]">
        {/* À esquerda, a visualização ocupa toda a altura útil da janela. */}
        <main className="piece-editor-drawing h-[65dvh] min-w-0 lg:h-full lg:min-h-0">
          <PieceViewer piece={piece} highlightId={highlightedOperationId} emphasis fillHeight
            graphic={{
              mode:graphicMode,selectedIds,snap:graphicSnap,grid32:graphicGrid32,
              diameter:graphicDiameter,length:graphicLength,slotWidth:graphicWidth,
              depth:graphicDepth,face:graphicFace,
              onSelect:selectGraphic,onCreate:insertGraphically,onMove:moveSelected,
            }} />
        </main>

        {/* À direita, os ajustes têm rolagem própria, sem reduzir o desenho. */}
        <aside aria-label="Comandos de ajuste da peça"
          className="piece-editor-sidebar min-w-0 space-y-3 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:pr-1">
          <OperationsPanel
            piece={piece}
            pieces={pieces}
            selectedOperationId={highlightedOperationId}
            onSelectOperation={(opId) => selectGraphic(selectedOperationId===opId?[]:[opId])}
            onUpdate={(opId, patch) => updateOperation(piece.id, opId, patch)}
            onSwitchContourRole={(opId, role) => {
              if (!window.confirm(role === "OUTER_CUT"
                ? "Usar este percurso como perfil externo da peça? O nesting será desatualizado e deverá ser recalculado. Confirme a geometria e a compensação antes de fabricar."
                : "Restaurar este percurso como corte interno e recuperar o contorno anterior?")) return;
              try {
                const patch = switchF4gContourRole(piece, opId, role);
                updatePiece(piece.id, patch);
                toast.success(`Contorno alterado para ${role}. Revise o plano e o TAP antes da fabricação.`);
              } catch (e) {
                toast.error(e instanceof Error ? e.message : "Não foi possível converter o contorno.");
              }
            }}
            onAdd={(op, scope) => addOperationToMatchingPieces(piece.id, op, scope)}
            onAddMany={(ops, scope) => addOperationsToMatchingPieces(piece.id, ops, scope)}
            onResolveUninterpreted={(opId,decision)=>{
              try{
                const updated=resolveF4gCustomPiece(piece,opId,decision);
                updatePiece(piece.id,{
                  operations:updated.operations,
                  ...(updated.f4gManualResolutionHistory ? { f4gManualResolutionHistory: updated.f4gManualResolutionHistory } : {}),
                });
                setSelectedOperationId(null);
                toast.success(decision.kind==="DISCARD"
                  ? "Operação F4G descartada, com histórico registrado. Reprocesse o nesting."
                  : "Usinagem convertida e registrada no histórico. Confira a validação e reprocesse o nesting.");
              }catch(e){
                toast.error(e instanceof Error?e.message:"Não foi possível resolver a usinagem.");
              }
            }}
            onRemove={(opId) => {
              if (selectedIds.includes(opId)) selectGraphic(selectedIds.filter(id=>id!==opId));
              removeOperation(piece.id, opId);
            }}
          />
          <BandingRotationPanel piece={piece} onChange={(patch) => updatePiece(piece.id, patch)} />
          <HingePanel piece={piece} onUpdate={(opId, patch) => updateOperation(piece.id, opId, patch)} />
          <Inspector
            piece={piece}
            onChange={changeInspector}
            onRemove={() => {
              removePiece(piece.id);
              toast.success("Peça removida. Reprocesse o nesting.");
              setTimeout(() => window.close(), 800);
            }}
          />
        </aside>
      </div>
    </div>
  );
}
