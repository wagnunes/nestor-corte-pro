import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { ClipboardList, Factory, ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/cnc/AppShell";
import { Button } from "@/components/ui/button";
import { listProjects } from "@/lib/projects.functions";
import { listProductionLots, listProductionUnits, releaseProductionLot, listProductionStations, saveProductionStation, listProductionMembers, saveProductionMember, saveProductionStationAccess, scanPieceAtCut, getProductionDashboard, scanPieceAtEdge, scanPieceAtCheck , scanPieceAtPack, listProductionVolumes, createProductionVolume, addProductionVolumePiece, closeProductionVolume } from "@/lib/production.functions";

export const Route = createFileRoute("/_authenticated/nestor-producao")({
  component: NestorProducaoPage,
  head: () => ({ meta: [{ title: "Nestor Produção — Lotes" }, { name: "description", content: "Acompanhe lotes e etapas de fabricação no Nestor Produção." }, { property: "og:title", content: "Nestor Produção — Lotes" }, { property: "og:description", content: "Acompanhe lotes e etapas de fabricação no Nestor Produção." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
});

type Lot = { id: string; code: string; project_name: string; client_name: string | null; status: string; released_at: string; source_project_id: string };
type Project = { id: string; name: string; client: string | null };
type Unit = { id: string; source_piece_code: string; copy_number: number; tracking_code: string };

function NestorProducaoPage() {
  const edgeScan = useServerFn(scanPieceAtEdge);
  const [edgeCode,setEdgeCode] = useState("");
  const [edgeBusy,setEdgeBusy] = useState(false);
  const [edgeResult,setEdgeResult] = useState("");
  const submitEdge = async () => {
    if(edgeBusy || !edgeCode.trim()) return;
    setEdgeBusy(true);setError("");setEdgeResult("");
    try {
      const result=await edgeScan({data:{trackingCode:edgeCode.trim(),eventKey:crypto.randomUUID()}});
      setEdgeResult("Colagem de borda registrada: "+result.lot_code+" · "+new Date(result.scanned_at).toLocaleString("pt-BR"));
      setEdgeCode("");
      await refresh();
      if(selectedLot) setDashboard(await loadDashboard({data:{lotId:selectedLot}}));
    } catch(e) {setError(e instanceof Error?e.message:"Falha ao registrar borda.");}
    finally {setEdgeBusy(false);}
  };
  const checkScan = useServerFn(scanPieceAtCheck);
  const [checkCode,setCheckCode] = useState("");
  const [checkBusy,setCheckBusy] = useState(false);
  const [checkResult,setCheckResult] = useState("");
  const submitCheck = async () => {
    if(checkBusy || !checkCode.trim()) return;
    setCheckBusy(true);setError("");setCheckResult("");
    try {
      const result=await checkScan({data:{trackingCode:checkCode.trim(),eventKey:crypto.randomUUID()}});
      setCheckResult("Limpeza e conferência registrada: "+result.lot_code+" · "+new Date(result.scanned_at).toLocaleString("pt-BR"));
      setCheckCode("");
      await refresh();
      if(selectedLot) setDashboard(await loadDashboard({data:{lotId:selectedLot}}));
    } catch(e) {setError(e instanceof Error?e.message:"Falha ao registrar conferência.");}
    finally {setCheckBusy(false);}
  };
  const closeVolume=useServerFn(closeProductionVolume);
  const submitCloseVolume=async()=>{
    const v=volumes.find(x=>x.id===volumeId);
    if(!v||v.status==="FECHADO"||v.pieceCount===0||volumeBusy||!selectedLot)return;
    if(!window.confirm("Fechar volume "+v.volume_number+" com "+v.pieceCount+" peça(s)?"))return;
    setVolumeBusy(true);setError("");
    try{await closeVolume({data:{volumeId:v.id}});setVolumes(await getVolumes({data:{lotId:selectedLot}}));setVolumeNotice("Volume fechado com sucesso.");}
    catch(e){setError(e instanceof Error?e.message:"Falha ao fechar volume.");}
    finally{setVolumeBusy(false);}
  };
  const packScan=useServerFn(scanPieceAtPack);
  const getVolumes=useServerFn(listProductionVolumes);
  const createVolume=useServerFn(createProductionVolume);
  const addVolumePiece=useServerFn(addProductionVolumePiece);
  const [packCode,setPackCode]=useState("");
  const [packNotice,setPackNotice]=useState("");
  const [packBusy,setPackBusy]=useState(false);
  const [moduleCode,setModuleCode]=useState("");
  const [availableModules,setAvailableModules]=useState<string[]>([]);
  const [volumeId,setVolumeId]=useState("");
  const [volumePieceCode,setVolumePieceCode]=useState("");
  const [volumes,setVolumes]=useState<Array<{id:string;module_code:string;volume_number:number;status:string;pieceCount:number}>>([]);
  const [volumeBusy,setVolumeBusy]=useState(false);
  const [volumeNotice,setVolumeNotice]=useState("");
  const cutScan = useServerFn(scanPieceAtCut);
  const [cutCode,setCutCode] = useState("");
  const [cutBusy,setCutBusy] = useState(false);
  const [cutResult,setCutResult] = useState("");
  const submitCut = async () => {
    if(cutBusy || !cutCode.trim()) return;
    setCutBusy(true);setError("");setCutResult("");
    try {
      const result = await cutScan({data:{trackingCode:cutCode.trim(),eventKey:crypto.randomUUID()}});
      setCutResult("Corte registrado: " + result.lot_code + " · " + new Date(result.scanned_at).toLocaleString("pt-BR"));
      setCutCode("");
      await refresh();
      if (selectedLot) setDashboard(await loadDashboard({data:{lotId:selectedLot}}));
    } catch(e) {setError(e instanceof Error ? e.message:"Falha na bipagem.");}
    finally {setCutBusy(false);}
  };
  const loadDashboard = useServerFn(getProductionDashboard);
  const [dashboard,setDashboard] = useState<{total:number;stations:Array<{id:string;code:string;name:string;position:number;active:boolean;processed:number}>}|null>(null);
  const [dashboardError,setDashboardError] = useState("");
  const getProjects = useServerFn(listProjects);
  const getLots = useServerFn(listProductionLots);
  const getUnits = useServerFn(listProductionUnits);
  const release = useServerFn(releaseProductionLot);
  const getStations = useServerFn(listProductionStations);
  const saveStation = useServerFn(saveProductionStation);
  const getMembers = useServerFn(listProductionMembers);
  const updateMember = useServerFn(saveProductionMember);
  const updateAccess = useServerFn(saveProductionStationAccess);
  const [members, setMembers] = useState<Array<{userId:string;orgRole:string;name:string;email:string;productionRole:"ADMIN"|"SUPERVISOR"|"OPERADOR"|null}>>([]);
  const [stationAccess, setStationAccess] = useState<Array<{station_id:string;user_id:string}>>([]);
  const [stations, setStations] = useState<Array<{id:string;code:string;name:string;position:number;active:boolean}>>([]);
  const [stationName, setStationName] = useState("");
  const [stationCode, setStationCode] = useState("");
  const [stationPosition, setStationPosition] = useState(6);
  const [projects, setProjects] = useState<Project[]>([]);
  const [lots, setLots] = useState<Lot[]>([]);
  const [projectId, setProjectId] = useState("");
  const [selectedLot, setSelectedLot] = useState("");
  const [units, setUnits] = useState<Unit[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const refresh = async () => {
    const [p, l, st, crew] = await Promise.all([getProjects(), getLots(), getStations(), getMembers()]);
    setMembers(crew.members); setStationAccess(crew.access);
    setStations(st);
    setProjects(p);
    setLots(l);
  };
  useEffect(() => { void refresh().catch(e => setError(e instanceof Error ? e.message : "Falha ao carregar produção.")); }, []);
  useEffect(() => {
    if (!selectedLot) { setDashboard(null); return; }
    let active = true;
    const reload = async () => {
      try { const response = await loadDashboard({data:{lotId:selectedLot}});
        if (active) { setDashboard(response); setDashboardError(""); }
      } catch(e) { if (active) setDashboardError(e instanceof Error ? e.message : "Erro nos indicadores."); }
    };
    void reload();
    const timer = setInterval(() => void reload(), 15000);
    return () => {active=false;clearInterval(timer);};
  }, [selectedLot]);
  useEffect(()=>{
    if(!selectedLot){setAvailableModules([]);setModuleCode("");return;}
    let active=true;
    void getUnits({data:{lotId:selectedLot}}).then((items:any[])=>{
      if(!active)return;
      const modules=new Set<string>();
      for(const unit of items){
        const raw=unit.piece_snapshot?.module;
        const code=(typeof raw==="object"&&raw!==null?raw.number:raw);
        modules.add(String(code??"").trim()||"NÃO INFORMADO");
      }
      setAvailableModules([...modules].sort((a,b)=>a.localeCompare(b,"pt-BR",{numeric:true})));
      setModuleCode("");
    }).catch(e=>{if(active)setError(e instanceof Error?e.message:"Falha ao buscar módulos.");});
    return()=>{active=false;};
  },[selectedLot]);
  useEffect(()=>{
    if(!selectedLot){setVolumes([]);setVolumeId("");return;}
    let active=true;
    const load=async()=>{try{const result=await getVolumes({data:{lotId:selectedLot}});if(active)setVolumes(result);}catch(e){if(active)setError(e instanceof Error?e.message:"Falha ao carregar volumes.");}};
    void load();const timer=setInterval(()=>void load(),15000);
    return()=>{active=false;clearInterval(timer);};
  },[selectedLot]);
  const submitPack=async()=>{
    if(packBusy||!packCode.trim())return;
    setPackBusy(true);setError("");setPackNotice("");
    try{const r=await packScan({data:{trackingCode:packCode.trim(),eventKey:crypto.randomUUID()}});
      setPackNotice("Entrada registrada: "+r.lot_code+" · "+new Date(r.scanned_at).toLocaleString("pt-BR"));setPackCode("");
      if(selectedLot)setDashboard(await loadDashboard({data:{lotId:selectedLot}}));
    }catch(e){setError(e instanceof Error?e.message:"Falha ao registrar Embalagem.");}
    finally{setPackBusy(false);}
  };
  const submitVolume=async()=>{
    if(!selectedLot||!moduleCode.trim()||volumeBusy)return;
    setVolumeBusy(true);setError("");setVolumeNotice("");
    try{const r=await createVolume({data:{lotId:selectedLot,moduleCode:moduleCode.trim()}});
      const vs=await getVolumes({data:{lotId:selectedLot}});setVolumes(vs);setVolumeId(r.id);setModuleCode("");
      setVolumeNotice("Volume criado. Registre as peças pertencentes a esse módulo.");
    }catch(e){setError(e instanceof Error?e.message:"Falha ao criar volume.");}
    finally{setVolumeBusy(false);}
  };
  const submitVolumePiece=async()=>{
    if(!volumeId||!volumePieceCode.trim()||volumeBusy||!selectedLot)return;
    setVolumeBusy(true);setError("");setVolumeNotice("");
    try{await addVolumePiece({data:{volumeId,trackingCode:volumePieceCode.trim()}});
      setVolumePieceCode("");setVolumes(await getVolumes({data:{lotId:selectedLot}}));setVolumeNotice("Peça adicionada ao volume.");
    }catch(e){setError(e instanceof Error?e.message:"Falha ao adicionar peça ao volume.");}
    finally{setVolumeBusy(false);}
  };
  const create = async () => {
    if (!projectId || busy || !window.confirm("Liberar este projeto para produção? As peças serão congeladas e receberão IDs individuais.")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const res = await release({ data: { projectId } });
      setNotice("Lote liberado: " + res.lotId);
      await refresh();
      setSelectedLot(res.lotId);
      setUnits(await getUnits({ data: { lotId: res.lotId } }));
    } catch(e) { setError(e instanceof Error ? e.message : "Não foi possível liberar o lote."); }
    finally { setBusy(false); }
  };
  const inspect = async (lotId: string) => {
    setSelectedLot(lotId); setError("");
    try { setUnits(await getUnits({ data: { lotId } })); }
    catch(e) { setError(e instanceof Error ? e.message : "Falha ao consultar unidades."); }
  };
  const createStation = async () => {
    setBusy(true); setError(""); setNotice("");
    try {
      await saveStation({ data: { id: null, code: stationCode, name: stationName, position: stationPosition, active: true } });
      setStationCode(""); setStationName("");
      await refresh();
      setNotice("Estação cadastrada com sucesso.");
    } catch(e) { setError(e instanceof Error ? e.message : "Falha ao cadastrar estação."); }
    finally { setBusy(false); }
  };
  return <div className="production-page space-y-4">
    <PageHeader title="Nestor Produção · Fase 1" description="Cadastre lotes com identificadores individuais, separados do projeto editável e das operações CNC."
      actions={<Button variant="outline" asChild><Link to="/producao">Baixa de sobras</Link></Button>} />
    {error && <p role="alert" className="rounded border border-destructive p-3 text-sm text-destructive">{error}</p>}
    {notice && <p role="status" className="rounded border border-primary p-3 text-sm">{notice}</p>}
    <section className="panel space-y-3 p-4">
      <h2 className="flex items-center gap-2 font-semibold"><Factory className="size-5"/> Bipagem — entrada na Embalagem</h2>
      <p className="text-xs text-muted-foreground">Somente peças que passaram pela Limpeza e conferência. Uma entrada por unidade e operador autorizado.</p>
      <form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();void submitPack();}}>
        <input aria-label="Código NP1 para Embalagem" value={packCode} onChange={e=>setPackCode(e.target.value)} autoComplete="off" placeholder="NP1:..."
          className="min-w-0 flex-1 rounded border border-input bg-card p-2 font-mono text-sm"/>
        <Button disabled={packBusy||!packCode.trim()} type="submit">{packBusy?"Registrando...":"Registrar Embalagem"}</Button>
      </form>
      {packNotice && <p role="status" className="text-sm">{packNotice}</p>}
    </section>
    <section className="panel space-y-3 p-4">
      <h2 className="font-semibold">Formação de volumes por módulo</h2>
      <p className="text-xs text-muted-foreground">Selecione o lote no painel. Selecione um módulo existente no projeto. Para peças sem módulo, selecione NÃO INFORMADO. Apenas peças já registradas na Embalagem podem compor volumes.</p>
      <div className="flex flex-wrap gap-2">
        <select aria-label="Módulo do novo volume" value={moduleCode} onChange={e=>setModuleCode(e.target.value)}
          className="min-w-0 flex-1 rounded border border-input bg-card p-2 text-sm">
          <option value="">Selecione um módulo do projeto...</option>
          {availableModules.map(m=><option key={m} value={m}>Módulo {m}</option>)}
        </select>
        <Button type="button" onClick={()=>void submitVolume()} disabled={!selectedLot||!moduleCode.trim()||volumeBusy}>Criar volume</Button>
      </div>
      <select aria-label="Volume para adicionar peça" value={volumeId} onChange={e=>setVolumeId(e.target.value)} className="w-full rounded border border-input bg-card p-2 text-sm">
        <option value="">Selecione o volume...</option>
        {volumes.map(v=><option key={v.id} value={v.id}>Volume {v.volume_number} · Módulo {v.module_code} · {v.pieceCount} peça(s) · {v.status}</option>)}
      </select>
      <form onSubmit={e=>{e.preventDefault();void submitVolumePiece();}} className="flex flex-wrap gap-2">
        <input aria-label="Código da peça para adicionar ao volume" placeholder="NP1:..." autoComplete="off" value={volumePieceCode} onChange={e=>setVolumePieceCode(e.target.value)} className="min-w-0 flex-1 rounded border border-input bg-card p-2 font-mono text-sm"/>
        <Button disabled={!volumeId||!volumePieceCode.trim()||volumeBusy} type="submit">Adicionar ao volume</Button>
      </form>
      <Button variant="outline" type="button" onClick={()=>void submitCloseVolume()}
        disabled={!volumeId||volumeBusy||!volumes.some(v=>v.id===volumeId&&v.status==="ABERTO"&&v.pieceCount>0)}>Fechar volume selecionado</Button>
      {volumeNotice && <p role="status" className="text-sm">{volumeNotice}</p>}
      <div className="space-y-1 text-sm">{volumes.map(v=><p key={v.id}>Volume {v.volume_number} · Módulo {v.module_code} · {v.pieceCount} peça(s)</p>)}</div>
    </section>
    <section className="panel space-y-3 p-4">
      <h2 className="flex items-center gap-2 font-semibold"><Factory className="size-5"/> Bipagem — entrada em Limpeza e conferência</h2>
      <p className="text-xs text-muted-foreground">A peça precisa ter passado pela Colagem de borda. Operador autorizado e apenas uma entrada por peça.</p>
      <form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();void submitCheck();}}>
        <input aria-label="Código rastreável para Limpeza e conferência" autoComplete="off" placeholder="NP1:..." value={checkCode}
          onChange={e=>setCheckCode(e.target.value)} className="min-w-0 flex-1 rounded border border-input bg-card p-2 font-mono text-sm"/>
        <Button type="submit" disabled={!checkCode.trim()||checkBusy}>{checkBusy?"Registrando...":"Registrar Limpeza e conferência"}</Button>
      </form>
      {checkResult && <p role="status" className="rounded border border-primary p-2 text-sm">{checkResult}</p>}
    </section>
    <section className="panel space-y-3 p-4">
      <h2 className="flex items-center gap-2 font-semibold"><Factory className="size-5"/> Bipagem — entrada na Colagem de borda</h2>
      <p className="text-xs text-muted-foreground">Somente peças previamente registradas no Corte. O operador deve ter permissão para Colagem de borda. Uma entrada por peça.</p>
      <form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();void submitEdge();}}>
        <input aria-label="Código rastreável para Colagem de borda" autoComplete="off" placeholder="NP1:..." value={edgeCode}
          onChange={e=>setEdgeCode(e.target.value)} className="min-w-0 flex-1 rounded border border-input bg-card p-2 font-mono text-sm"/>
        <Button type="submit" disabled={!edgeCode.trim()||edgeBusy}>{edgeBusy?"Registrando...":"Registrar Colagem de borda"}</Button>
      </form>
      {edgeResult && <p role="status" className="rounded border border-primary p-2 text-sm">{edgeResult}</p>}
    </section>
    <section className="panel space-y-3 p-4">
      <h2 className="flex items-center gap-2 font-semibold"><ClipboardList className="size-5"/> Painel de acompanhamento</h2>
      <p className="text-xs text-muted-foreground">Indicadores atualizados automaticamente a cada 15 segundos.</p>
      <select aria-label="Lote do painel" value={selectedLot} onChange={e=>{setSelectedLot(e.target.value);setDashboard(null);}}
        className="w-full rounded border border-input bg-card p-2 text-sm">
        <option value="">Selecione um lote...</option>
        {lots.map(l=><option key={l.id} value={l.id}>{l.code} · {l.project_name} · {l.status}</option>)}
      </select>
      {dashboardError && <p role="alert" className="text-sm text-destructive">{dashboardError}</p>}
      {dashboard && <>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <div className="rounded border p-3"><p className="text-xs text-muted-foreground">Total de unidades</p><strong className="text-2xl">{dashboard.total}</strong></div>
          <div className="rounded border p-3"><p className="text-xs text-muted-foreground">No Corte</p><strong className="text-2xl">{dashboard.stations.find(s=>s.code==="CORTE")?.processed ?? 0}</strong></div>
          <div className="rounded border p-3"><p className="text-xs text-muted-foreground">Pendentes no Corte</p><strong className="text-2xl">{Math.max(0,dashboard.total-(dashboard.stations.find(s=>s.code==="CORTE")?.processed ?? 0))}</strong></div>
        </div>
        {dashboard.stations.map(st=>{
          const pct = dashboard.total?Math.round(st.processed/dashboard.total*100):0;
          return <div key={st.id} className="space-y-1 rounded border p-3">
            <div className="flex justify-between gap-2 text-sm"><strong>{st.position}. {st.name}</strong><span>{st.processed}/{dashboard.total} · {pct}%</span></div>
            <div role="progressbar" aria-label={st.name} aria-valuemin={0} aria-valuemax={dashboard.total} aria-valuenow={st.processed}
              className="h-2 overflow-hidden rounded bg-muted"><div className="h-full bg-primary" style={{width:pct+"%"}}/></div>
            <p className="text-xs text-muted-foreground">{Math.max(0,dashboard.total-st.processed)} sem registro{!st.active?" · inativa":""}</p>
          </div>;
        })}
        <p className="text-xs text-muted-foreground">Contagem por unidades distintas com evento no setor, não por conclusão da etapa. Os setores ainda sem bipagem exibem zero.</p>
      </>}
    </section>
    <section className="panel space-y-3 p-4">
      <h2 className="flex items-center gap-2 font-semibold"><Factory className="size-5"/> Bipagem — entrada no Corte</h2>
      <p className="text-xs text-muted-foreground">Leia com o scanner o código NP1 da peça ou digite-o. O usuário precisa estar cadastrado e autorizado para Corte. Cada peça só pode entrar uma vez.</p>
      <form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();void submitCut();}}>
        <input aria-label="Código rastreável da peça" autoComplete="off" placeholder="NP1:..." value={cutCode} onChange={e=>setCutCode(e.target.value)}
          className="min-w-0 flex-1 rounded border border-input bg-card p-2 font-mono text-sm"/>
        <Button type="submit" disabled={!cutCode.trim()||cutBusy}>{cutBusy?"Registrando...":"Registrar Corte"}</Button>
      </form>
      {cutResult && <p role="status" className="rounded border border-primary p-2 text-sm">{cutResult}</p>}
    </section>
    <section className="panel space-y-3 p-4">
      <h2 className="flex items-center gap-2 font-semibold"><Factory className="size-5" /> Liberar projeto para fabricação</h2>
      <p className="text-xs text-muted-foreground">Somente projetos salvos na nuvem. Um lote por projeto; liberar novamente retorna o mesmo lote, sem duplicar peças.</p>
      <label className="block text-sm">Projeto salvo
        <select className="mt-2 w-full rounded border border-input bg-card p-2" value={projectId} onChange={e => setProjectId(e.target.value)}>
          <option value="">Selecione o projeto...</option>
          {projects.map(p => <option key={p.id} value={p.id}>{p.name}{p.client ? " · " + p.client : ""}</option>)}
        </select>
      </label>
      <Button disabled={!projectId || busy} onClick={create}>{busy ? "Liberando..." : "Liberar lote de produção"}</Button>
    </section>
    <section className="panel space-y-3 p-4">
      <h2 className="flex items-center gap-2 font-semibold"><ClipboardList className="size-5" /> Lotes liberados</h2>
      {!lots.length && <p className="text-sm text-muted-foreground">Nenhum lote liberado.</p>}
      {lots.map(l => <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-border p-3 text-sm">
        <div><strong>{l.code}</strong> · {l.project_name}<p className="text-xs text-muted-foreground">{l.client_name ?? "Cliente não informado"} · {l.status}</p></div>
        <Button variant="outline" size="sm" onClick={() => void inspect(l.id)}>Consultar peças</Button>
      </div>)}
    </section>
    <section className="panel space-y-3 p-4">
      <h2 className="flex items-center gap-2 font-semibold"><Factory className="size-5"/> Estações de produção</h2>
      <p className="text-xs text-muted-foreground">O cadastro de estações é restrito a administradores da empresa. Nomes e ordens podem ser ajustados em etapas posteriores.</p>
      <div className="grid gap-2 sm:grid-cols-3">
        <input aria-label="Código da estação" placeholder="Código (ex.: LIXA)" value={stationCode} onChange={e=>setStationCode(e.target.value)} className="rounded border border-input bg-card p-2 text-sm"/>
        <input aria-label="Nome da estação" placeholder="Nome da estação" value={stationName} onChange={e=>setStationName(e.target.value)} className="rounded border border-input bg-card p-2 text-sm"/>
        <input aria-label="Ordem da estação" type="number" min="1" max="100" value={stationPosition} onChange={e=>setStationPosition(Number(e.target.value))} className="rounded border border-input bg-card p-2 text-sm"/>
      </div>
      <Button variant="outline" disabled={busy || !stationCode.trim() || !stationName.trim()} onClick={createStation}>Cadastrar estação</Button>
      <div className="flex flex-wrap gap-2">{stations.map(st=><span key={st.id} className="rounded border border-border px-3 py-2 text-xs">{st.position}. {st.name} ({st.code}){!st.active ? " · Inativa":""}</span>)}</div>
    </section>
    <section className="panel space-y-3 p-4">
      <h2 className="flex items-center gap-2 font-semibold"><ShieldCheck className="size-5"/> Operadores e permissões</h2>
      <p className="text-xs text-muted-foreground">Somente usuários que já pertencem à empresa podem receber acesso ao Nestor Produção.</p>
      {members.map(member => <div key={member.userId} className="space-y-2 rounded border border-border p-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><strong>{member.name || member.email || member.userId}</strong><p className="text-xs text-muted-foreground">{member.email} · Empresa: {member.orgRole}</p></div>
          <select aria-label="Perfil de produção" className="rounded border border-input bg-card p-2 text-xs"
            value={member.productionRole ?? ""} disabled={busy}
            onChange={async e => {
              const role = e.target.value as "ADMIN"|"SUPERVISOR"|"OPERADOR";
              if (!role || !window.confirm("Confirmar alteração de perfil para " + role + "?")) return;
              setBusy(true); setError("");
              try { await updateMember({data:{userId:member.userId,role}}); await refresh(); }
              catch(err) { setError(err instanceof Error ? err.message : "Falha na permissão."); }
              finally { setBusy(false); }
            }}>
            <option value="">Não cadastrado</option>
            <option value="ADMIN">Administrador</option>
            <option value="SUPERVISOR">Supervisor</option>
            <option value="OPERADOR">Operador</option>
          </select>
        </div>
        {member.productionRole && <div className="flex flex-wrap gap-3">
          {stations.map(st => <label key={st.id} className="flex items-center gap-1 text-xs">
            <input type="checkbox" disabled={busy} checked={stationAccess.some(a=>a.user_id===member.userId&&a.station_id===st.id)}
              onChange={async e => {
                setBusy(true); setError("");
                try { await updateAccess({data:{stationId:st.id,userId:member.userId,allowed:e.target.checked}}); await refresh(); }
                catch(err) { setError(err instanceof Error ? err.message : "Falha ao atribuir estação."); }
                finally { setBusy(false); }
              }}/>
            {st.name}
          </label>)}
        </div>}
      </div>)}
    </section>
    {selectedLot && <section className="panel space-y-3 p-4">
      <h2 className="flex items-center gap-2 font-semibold"><ShieldCheck className="size-5" /> Unidades individuais · {units.length} exibidas</h2>
      <p className="text-xs text-muted-foreground">Identificadores NP1 exclusivos. Consulta limitada às primeiras 5.000 unidades.</p>
      <div className="max-h-80 overflow-auto">
        <table className="w-full text-left text-xs"><thead><tr><th className="p-2">Código original</th><th className="p-2">Unidade</th><th className="p-2">Código rastreável</th></tr></thead>
          <tbody>{units.map(u => <tr key={u.id} className="border-t border-border"><td className="p-2">{u.source_piece_code}</td><td className="p-2">{u.copy_number}</td><td className="break-all p-2 font-mono">{u.tracking_code}</td></tr>)}</tbody>
        </table>
      </div>
    </section>}
  </div>;
}
