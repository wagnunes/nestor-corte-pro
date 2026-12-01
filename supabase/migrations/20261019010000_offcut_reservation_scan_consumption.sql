-- Fluxo de sobras com ID físico único, reserva por projeto e baixa pela bipagem.
-- Pré-requisito: tabelas projects, nesting_results, offcuts e helpers de organização.
ALTER TABLE public.offcuts
  ADD COLUMN reserved_project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  ADD COLUMN reserved_at timestamptz;

CREATE INDEX offcuts_reserved_project_idx ON public.offcuts(reserved_project_id) WHERE reserved_project_id IS NOT NULL;
CREATE INDEX offcuts_available_for_nesting_idx ON public.offcuts(organization_id, thickness, material)
  WHERE consumed_at IS NULL AND reserved_project_id IS NULL;

CREATE TABLE public.offcut_stock_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  offcut_id uuid NOT NULL REFERENCES public.offcuts(id) ON DELETE RESTRICT,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action text NOT NULL CHECK (action IN ('RESERVED', 'RELEASED', 'CONSUMED')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX offcut_stock_events_lookup_idx ON public.offcut_stock_events(organization_id, offcut_id, created_at DESC);
GRANT SELECT ON public.offcut_stock_events TO authenticated;
GRANT ALL ON public.offcut_stock_events TO service_role;
ALTER TABLE public.offcut_stock_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY offcut_events_own_org ON public.offcut_stock_events FOR SELECT TO authenticated
  USING (organization_id = public.user_org_id());

-- A lista de IDs é calculada no servidor a partir do nesting SALVO no banco.
-- O cliente não pode reservar IDs arbitrários. Toda a operação ocorre numa transação.
CREATE OR REPLACE FUNCTION public.reserve_project_offcuts(p_project_id uuid)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_org uuid;
  v_nesting jsonb;
  v_stale boolean;
  v_ids uuid[];
  v_row public.offcuts%ROWTYPE;
  v_count integer := 0;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sessão não autenticada'; END IF;
  SELECT organization_id INTO v_org FROM public.projects
    WHERE id = p_project_id AND organization_id = public.user_org_id() FOR UPDATE;
  IF v_org IS NULL OR NOT public.can_write_org(v_org) THEN
    RAISE EXCEPTION 'Projeto não autorizado para reserva';
  END IF;

  SELECT data, stale INTO v_nesting, v_stale FROM public.nesting_results
    WHERE project_id = p_project_id;
  IF NOT FOUND OR v_stale THEN
    v_ids := ARRAY[]::uuid[];
  ELSE
    SELECT COALESCE(array_agg(DISTINCT (sh->>'offcutId')::uuid ORDER BY (sh->>'offcutId')::uuid), ARRAY[]::uuid[])
      INTO v_ids
    FROM jsonb_array_elements(COALESCE(v_nesting->'sheets', '[]'::jsonb)) sh
    WHERE NULLIF(sh->>'offcutId', '') IS NOT NULL;
  END IF;

  -- Uma reserva liberada/cancelada não pode reaparecer apenas porque
  -- alguém salvou novamente uma versão antiga do nesting.
  -- É obrigatório gerar um novo plano com createdAt posterior à liberação.
  IF EXISTS (
    SELECT 1
      FROM public.offcut_stock_events evt
     WHERE evt.organization_id = v_org AND evt.project_id = p_project_id
       AND evt.action = 'RELEASED' AND evt.offcut_id = ANY(v_ids)
       AND evt.created_at >= COALESCE(NULLIF(v_nesting->>'createdAt', '')::timestamptz, '-infinity'::timestamptz)
  ) THEN
    RAISE EXCEPTION 'Nesting antigo: uma das sobras foi liberada. Reprocesse o nesting antes de salvar novamente';
  END IF;

  -- Ordenação de locks impede que duas reservas simultâneas causem deadlock.
  FOR v_row IN SELECT * FROM public.offcuts
    WHERE organization_id = v_org AND (id = ANY(v_ids) OR reserved_project_id = p_project_id)
    ORDER BY id FOR UPDATE
  LOOP
    IF v_row.id = ANY(v_ids) THEN
      IF v_row.consumed_at IS NOT NULL AND v_row.consumed_project_id IS DISTINCT FROM p_project_id THEN
        RAISE EXCEPTION 'Sobra % já foi consumida em outro projeto', v_row.id;
      END IF;
      IF v_row.reserved_project_id IS NOT NULL AND v_row.reserved_project_id <> p_project_id THEN
        RAISE EXCEPTION 'Sobra % já está reservada para outro projeto', v_row.id;
      END IF;
    END IF;
  END LOOP;

  IF (SELECT count(*) FROM public.offcuts
      WHERE organization_id = v_org AND id = ANY(v_ids)) <> cardinality(v_ids) THEN
    RAISE EXCEPTION 'Há sobras inexistentes ou de outra empresa no nesting';
  END IF;

  -- Libera sobras retiradas do nesting e evita deixar reservas antigas presas.
  INSERT INTO public.offcut_stock_events (organization_id, offcut_id, project_id, actor_id, action)
  SELECT v_org, id, p_project_id, auth.uid(), 'RELEASED'
    FROM public.offcuts
    WHERE reserved_project_id = p_project_id AND NOT (id = ANY(v_ids)) AND consumed_at IS NULL;
  UPDATE public.offcuts SET reserved_project_id = NULL, reserved_at = NULL
    WHERE reserved_project_id = p_project_id AND NOT (id = ANY(v_ids)) AND consumed_at IS NULL;

  INSERT INTO public.offcut_stock_events (organization_id, offcut_id, project_id, actor_id, action)
  SELECT v_org, id, p_project_id, auth.uid(), 'RESERVED'
    FROM public.offcuts
    WHERE organization_id = v_org AND id = ANY(v_ids)
      AND consumed_at IS NULL AND reserved_project_id IS NULL;
  UPDATE public.offcuts
    SET reserved_project_id = p_project_id, reserved_at = now()
    WHERE organization_id = v_org AND id = ANY(v_ids)
      AND consumed_at IS NULL AND reserved_project_id IS NULL;

  SELECT count(*) INTO v_count FROM public.offcuts
    WHERE organization_id = v_org AND reserved_project_id = p_project_id AND consumed_at IS NULL;
  RETURN v_count;
END;
$$;

-- Baixa definitiva EXCLUSIVAMENTE pelo identificador UUID da etiqueta
-- registrada e já reservada ao projeto. Segundo scan é idempotente.
CREATE OR REPLACE FUNCTION public.consume_reserved_offcut(p_offcut_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_row public.offcuts%ROWTYPE;
  v_consumed_at timestamptz;
  v_status text := 'consumed';
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sessão não autenticada'; END IF;
  SELECT * INTO v_row FROM public.offcuts WHERE id = p_offcut_id
    AND organization_id = public.user_org_id() FOR UPDATE;
  IF NOT FOUND OR NOT public.can_write_org(v_row.organization_id) THEN
    RAISE EXCEPTION 'Sobra não encontrada ou não autorizada';
  END IF;

  -- Todos os dados são devolvidos na MESMA transação da baixa.
  -- Não existe segunda consulta que possa falhar após o consumo.
  IF v_row.consumed_at IS NOT NULL THEN
    v_status := 'already_consumed';
    v_consumed_at := v_row.consumed_at;
  ELSE
    IF v_row.reserved_project_id IS NULL THEN
      RAISE EXCEPTION 'Sobra disponível: deve ser reservada por um nesting salvo antes da bipagem';
    END IF;
    v_consumed_at := now();
    UPDATE public.offcuts
      SET consumed_at = v_consumed_at, consumed_project_id = v_row.reserved_project_id,
          reserved_project_id = NULL, reserved_at = NULL
      WHERE id = p_offcut_id AND consumed_at IS NULL;
    INSERT INTO public.offcut_stock_events (organization_id, offcut_id, project_id, actor_id, action)
      VALUES (v_row.organization_id, p_offcut_id, v_row.reserved_project_id, auth.uid(), 'CONSUMED');
  END IF;
  RETURN jsonb_build_object(
    'status', v_status, 'id', v_row.id, 'material', v_row.material,
    'width', v_row.width, 'height', v_row.height, 'thickness', v_row.thickness,
    'consumed_at', v_consumed_at,
    'project_id', CASE WHEN v_status = 'consumed' THEN v_row.reserved_project_id ELSE v_row.consumed_project_id END
  );
END;
$$;

-- Liberação consciente após cancelamento de produção, com trilha de auditoria.
CREATE OR REPLACE FUNCTION public.release_reserved_offcut(p_offcut_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_row public.offcuts%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sessão não autenticada'; END IF;
  SELECT * INTO v_row FROM public.offcuts WHERE id = p_offcut_id
    AND organization_id = public.user_org_id() FOR UPDATE;
  IF NOT FOUND OR NOT public.can_write_org(v_row.organization_id) THEN
    RAISE EXCEPTION 'Sobra não encontrada ou não autorizada';
  END IF;
  IF v_row.consumed_at IS NOT NULL THEN RAISE EXCEPTION 'Sobra já consumida; baixa não pode ser desfeita por liberar reserva'; END IF;
  IF v_row.reserved_project_id IS NULL THEN RETURN false; END IF;
  -- A liberação torna inválido o nesting salvo que ainda referenciava
  -- esta sobra. O projeto precisa ser reprocessado antes de novo uso/exportação.
  UPDATE public.nesting_results SET stale = true
    WHERE project_id = v_row.reserved_project_id;
  UPDATE public.offcuts SET reserved_project_id = NULL, reserved_at = NULL WHERE id = p_offcut_id;
  INSERT INTO public.offcut_stock_events (organization_id, offcut_id, project_id, actor_id, action)
    VALUES (v_row.organization_id, p_offcut_id, v_row.reserved_project_id, auth.uid(), 'RELEASED');
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.reserve_project_offcuts(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.consume_reserved_offcut(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.release_reserved_offcut(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reserve_project_offcuts(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.consume_reserved_offcut(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.release_reserved_offcut(uuid) TO authenticated;

-- Defesas para clientes web autenticados: status de reserva/consumo só muda
-- através das RPCs acima (SECURITY DEFINER, validação por organização).
REVOKE INSERT, UPDATE ON TABLE public.offcuts FROM authenticated;
GRANT INSERT (user_id, material, thickness, width, height, source, notes, origin_project_id)
  ON TABLE public.offcuts TO authenticated;
GRANT UPDATE (material, thickness, width, height, source, notes, origin_project_id)
  ON TABLE public.offcuts TO authenticated;

-- Mesmo que um cliente tente o DELETE REST direto, não pode apagar uma
-- reserva/baixa e eliminar a trilha de auditoria.
CREATE OR REPLACE FUNCTION public.prevent_deleting_used_offcut()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF OLD.consumed_at IS NOT NULL OR OLD.reserved_project_id IS NOT NULL THEN
    RAISE EXCEPTION 'Sobra reservada ou consumida não pode ser excluída';
  END IF;
  IF EXISTS (SELECT 1 FROM public.offcut_stock_events evt WHERE evt.offcut_id = OLD.id) THEN
    RAISE EXCEPTION 'Sobra com histórico de movimentações não pode ser excluída';
  END IF;
  RETURN OLD;
END;
$$;
CREATE TRIGGER trg_prevent_offcut_delete BEFORE DELETE ON public.offcuts
  FOR EACH ROW EXECUTE FUNCTION public.prevent_deleting_used_offcut();
REVOKE ALL ON FUNCTION public.prevent_deleting_used_offcut() FROM PUBLIC, anon, authenticated;
