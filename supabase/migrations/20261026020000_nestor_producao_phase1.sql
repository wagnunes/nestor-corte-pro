-- Nestor Produção Fase 1. Estrutura isolada dos motores CNC.
CREATE TABLE public.production_lots (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
 source_project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
 code text NOT NULL,
 project_name text NOT NULL,
 client_name text,
 status text NOT NULL DEFAULT 'LIBERADO' CHECK (status IN ('RASCUNHO','LIBERADO','EM_PRODUCAO','CONCLUIDO','CANCELADO')),
 source_snapshot jsonb NOT NULL,
 released_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 released_at timestamptz NOT NULL DEFAULT now(),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (source_project_id), UNIQUE (organization_id, code)
);
CREATE INDEX production_lots_org_idx ON public.production_lots(organization_id, released_at DESC);

CREATE TABLE public.production_piece_units (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
 lot_id uuid NOT NULL REFERENCES public.production_lots(id) ON DELETE RESTRICT,
 source_piece_id text NOT NULL,
 source_piece_code text NOT NULL,
 copy_number integer NOT NULL CHECK (copy_number > 0),
 tracking_code text NOT NULL UNIQUE,
 piece_snapshot jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (lot_id, source_piece_id, copy_number)
);
CREATE INDEX production_piece_units_lot_idx ON public.production_piece_units(lot_id, source_piece_code);

CREATE TABLE public.production_stations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
 code text NOT NULL,
 name text NOT NULL,
 position integer NOT NULL CHECK (position > 0),
 active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (organization_id, code), UNIQUE (organization_id, position)
);
CREATE TABLE public.production_members (
 organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 role text NOT NULL CHECK (role IN ('ADMIN','SUPERVISOR','OPERADOR')),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (organization_id, user_id)
);
CREATE TABLE public.production_station_access (
 station_id uuid NOT NULL REFERENCES public.production_stations(id) ON DELETE CASCADE,
 organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 PRIMARY KEY (station_id, user_id),
 FOREIGN KEY (organization_id, user_id) REFERENCES public.production_members(organization_id,user_id)
);
CREATE TABLE public.production_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
 lot_id uuid NOT NULL REFERENCES public.production_lots(id) ON DELETE RESTRICT,
 piece_unit_id uuid REFERENCES public.production_piece_units(id) ON DELETE RESTRICT,
 station_id uuid REFERENCES public.production_stations(id) ON DELETE RESTRICT,
 actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 event_key uuid NOT NULL,
 event_type text NOT NULL,
 payload jsonb NOT NULL DEFAULT '{}'::jsonb,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (organization_id, event_key)
);
CREATE INDEX production_events_unit_idx ON public.production_events(piece_unit_id, created_at);
-- Apenas leitura pelo cliente. Alterações críticas sempre através de RPCs verificadas.
DO $$
DECLARE tbl text;
BEGIN
 FOREACH tbl IN ARRAY ARRAY['production_lots','production_piece_units','production_stations','production_members','production_station_access','production_events']
 LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',tbl);
  EXECUTE format('GRANT SELECT ON public.%I TO authenticated',tbl);
  EXECUTE format('GRANT ALL ON public.%I TO service_role',tbl);
  EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (organization_id = public.user_org_id())',tbl || '_tenant_read',tbl);
 END LOOP;
END $$;

-- Liberação atômica: não recebe peças arbitrárias do cliente, usa apenas projeto salvo.
CREATE OR REPLACE FUNCTION public.release_production_lot(p_project_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
 v_project public.projects%ROWTYPE;
 v_org uuid;
 v_lot uuid;
 v_code text;
 v_invalid integer;
 v_total integer;
 v_existing uuid;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Autenticação obrigatória'; END IF;
 SELECT * INTO v_project FROM public.projects
  WHERE id = p_project_id AND organization_id = public.user_org_id() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Projeto inexistente ou sem acesso'; END IF;
 v_org := v_project.organization_id;
 IF NOT public.can_write_org(v_org) THEN RAISE EXCEPTION 'Sem permissão de liberação'; END IF;
 SELECT id INTO v_existing FROM public.production_lots WHERE source_project_id = p_project_id;
 IF v_existing IS NOT NULL THEN RETURN v_existing; END IF;
 SELECT count(*) INTO v_invalid FROM public.project_pieces
  WHERE project_id = p_project_id AND (
    COALESCE(data->>'id','') = '' OR COALESCE(data->>'code','') = ''
    OR COALESCE((data->>'quantity') ~ '^[0-9]+$' ,false) = false
    OR CASE WHEN (data->>'quantity') ~ '^[0-9]+$'
       THEN (data->>'quantity')::numeric NOT BETWEEN 1 AND 10000
       ELSE true END
  );
 IF v_invalid > 0 THEN RAISE EXCEPTION 'Projeto tem % cadastro(s) de peça inválidos',v_invalid; END IF;
 SELECT COALESCE(sum((data->>'quantity')::integer),0) INTO v_total
 FROM public.project_pieces WHERE project_id = p_project_id;
 IF v_total < 1 OR v_total > 50000 THEN
   RAISE EXCEPTION 'Quantidade total de peças fora do limite (1 a 50000)';
 END IF;
 -- Um código opaco evita conflito entre empresas e projetos.
 v_lot := gen_random_uuid();
 v_code := 'NP-' || upper(substr(replace(v_lot::text,'-',''),1,12));
 INSERT INTO public.production_lots
   (id,organization_id,source_project_id,code,project_name,client_name,source_snapshot,released_by)
 VALUES (v_lot,v_org,p_project_id,v_code,v_project.name,v_project.client,
    jsonb_build_object('projectData',v_project.project_data,'settings',v_project.settings,
                       'version',v_project.grain_y_axis_version),auth.uid());
 INSERT INTO public.production_piece_units
   (organization_id,lot_id,source_piece_id,source_piece_code,copy_number,tracking_code,piece_snapshot)
 SELECT v_org,v_lot,pc.data->>'id',pc.data->>'code',serial.n,
        'NP1:' || gen_random_uuid()::text,pc.data
 FROM public.project_pieces pc
 CROSS JOIN LATERAL generate_series(1,(pc.data->>'quantity')::integer) AS serial(n)
 WHERE pc.project_id = p_project_id;
 -- Estados iniciais das estações, sem exigir registro de bipagem nesta fase.
 INSERT INTO public.production_stations(organization_id,code,name,position)
 SELECT v_org,s.code,s.name,s.position
 FROM (VALUES ('CORTE','Corte',1),('BORDA','Colagem de borda',2),
              ('CONFERENCIA','Limpeza e conferência',3),('EMBALAGEM','Embalagem',4),
              ('EXPEDICAO','Expedição',5)) s(code,name,position)
 WHERE NOT EXISTS (SELECT 1 FROM public.production_stations WHERE organization_id = v_org)
 ON CONFLICT (organization_id,code) DO NOTHING;
 RETURN v_lot;
END;
$$;
REVOKE ALL ON FUNCTION public.release_production_lot(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.release_production_lot(uuid) TO authenticated;


-- Cadastro de estações administrado por membros 'admin' da própria empresa.
CREATE OR REPLACE FUNCTION public.manage_production_station(
 p_station_id uuid, p_code text, p_name text, p_position integer, p_active boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_org uuid := public.user_org_id(); v_id uuid;
BEGIN
 IF auth.uid() IS NULL OR v_org IS NULL
   OR NOT public.has_org_role(v_org,ARRAY['admin']::public.org_role[]) THEN
   RAISE EXCEPTION 'Somente administradores da empresa podem alterar estações';
 END IF;
 IF p_code IS NULL OR p_name IS NULL OR p_position IS NULL OR p_active IS NULL
    OR length(trim(p_code)) NOT BETWEEN 1 AND 40
    OR length(trim(p_name)) NOT BETWEEN 1 AND 120 OR p_position NOT BETWEEN 1 AND 100
    THEN RAISE EXCEPTION 'Dados da estação inválidos'; END IF;
 IF p_station_id IS NULL THEN
  INSERT INTO public.production_stations(organization_id,code,name,position,active)
  VALUES(v_org,upper(trim(p_code)),trim(p_name),p_position,p_active) RETURNING id INTO v_id;
 ELSE
  UPDATE public.production_stations SET code=upper(trim(p_code)), name=trim(p_name),
   position=p_position,active=p_active
  WHERE id=p_station_id AND organization_id=v_org RETURNING id INTO v_id;
  IF v_id IS NULL THEN RAISE EXCEPTION 'Estação não encontrada'; END IF;
 END IF;
 RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.manage_production_station(uuid,text,text,integer,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.manage_production_station(uuid,text,text,integer,boolean) TO authenticated;


-- Administração dos operadores: valida vínculo na tabela real organization_members.
CREATE OR REPLACE FUNCTION public.manage_production_member(
 p_user_id uuid, p_role text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_org uuid := public.user_org_id();
BEGIN
 IF auth.uid() IS NULL OR v_org IS NULL OR NOT public.has_org_role(v_org, ARRAY['admin']::public.org_role[]) THEN
  RAISE EXCEPTION 'Somente administradores da empresa podem gerenciar operadores';
 END IF;
 IF p_role IS NULL OR p_role NOT IN ('ADMIN','SUPERVISOR','OPERADOR') THEN
  RAISE EXCEPTION 'Papel de produção inválido';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.organization_members
               WHERE organization_id=v_org AND user_id=p_user_id) THEN
  RAISE EXCEPTION 'Usuário não pertence à empresa';
 END IF;
 INSERT INTO public.production_members(organization_id,user_id,role)
 VALUES(v_org,p_user_id,p_role)
 ON CONFLICT(organization_id,user_id) DO UPDATE SET role=EXCLUDED.role;
END $$;
REVOKE ALL ON FUNCTION public.manage_production_member(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.manage_production_member(uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.manage_production_station_access(
 p_station_id uuid, p_user_id uuid, p_allowed boolean
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_org uuid := public.user_org_id();
BEGIN
 IF auth.uid() IS NULL OR v_org IS NULL OR NOT public.has_org_role(v_org, ARRAY['admin']::public.org_role[]) THEN
  RAISE EXCEPTION 'Somente administradores da empresa podem atribuir estações';
 END IF;
 IF p_allowed IS NULL OR NOT EXISTS(SELECT 1 FROM public.production_stations
                                    WHERE organization_id=v_org AND id=p_station_id) THEN
  RAISE EXCEPTION 'Estação inválida ou de outra empresa';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.production_members
               WHERE organization_id=v_org AND user_id=p_user_id) THEN
  RAISE EXCEPTION 'Operador não cadastrado nesta empresa';
 END IF;
 IF p_allowed THEN
  INSERT INTO public.production_station_access(station_id,organization_id,user_id)
  VALUES(p_station_id,v_org,p_user_id)
  ON CONFLICT(station_id,user_id) DO NOTHING;
 ELSE
  DELETE FROM public.production_station_access
  WHERE station_id=p_station_id AND organization_id=v_org AND user_id=p_user_id;
 END IF;
END $$;
REVOKE ALL ON FUNCTION public.manage_production_station_access(uuid,uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.manage_production_station_access(uuid,uuid,boolean) TO authenticated;

-- Impede vinculação direta inconsistente de estação e empresa até sob service role.
CREATE OR REPLACE FUNCTION public.check_production_station_access_org()
RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.production_stations s
               WHERE s.id=NEW.station_id AND s.organization_id=NEW.organization_id) THEN
  RAISE EXCEPTION 'Estação pertence a outra empresa';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER production_station_access_org_guard
BEFORE INSERT OR UPDATE ON public.production_station_access
FOR EACH ROW EXECUTE FUNCTION public.check_production_station_access_org();
