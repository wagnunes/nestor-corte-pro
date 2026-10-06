ALTER TABLE public.organizations ADD COLUMN IF NOT EXISTS features jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.organizations ADD COLUMN IF NOT EXISTS limits jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE OR REPLACE FUNCTION public.org_limit(_org uuid, _key text) RETURNS int
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT COALESCE(
     NULLIF((SELECT o.limits ->> _key FROM public.organizations o WHERE o.id = _org), '')::int,
     (SELECT NULLIF(p.limits ->> _key, '')::int FROM public.subscriptions s JOIN public.plans p ON p.id = s.plan_id WHERE s.organization_id = _org)
   ) $$;

CREATE OR REPLACE FUNCTION public.org_within_limit(_org uuid, _key text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS
$$
DECLARE lim int := public.org_limit(_org, _key); used int;
BEGIN
  IF lim IS NULL THEN RETURN true; END IF;
  IF _key = 'max_users' THEN SELECT count(*) INTO used FROM public.organization_members WHERE organization_id = _org;
  ELSIF _key = 'max_projects' THEN SELECT count(*) INTO used FROM public.projects WHERE organization_id = _org;
  ELSIF _key = 'max_offcuts' THEN SELECT count(*) INTO used FROM public.offcuts WHERE organization_id = _org AND consumed_at IS NULL;
  ELSIF _key = 'max_machines' THEN SELECT count(*) INTO used FROM public.machine_brands WHERE organization_id = _org;
  ELSE RETURN true; END IF;
  RETURN used < lim;
END $$;

CREATE OR REPLACE FUNCTION public.guard_org_row() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS
$$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF auth.uid() IS NOT NULL THEN
      NEW.organization_id := public.user_org_id();
      IF NEW.organization_id IS NULL THEN RAISE EXCEPTION 'Usuário sem empresa'; END IF;
      IF TG_TABLE_NAME = 'projects' AND NOT public.org_within_limit(NEW.organization_id, 'max_projects') THEN
        RAISE EXCEPTION 'PLAN_LIMIT: Seu plano atingiu o limite permitido. Faça upgrade para continuar.';
      END IF;
      IF TG_TABLE_NAME = 'offcuts' AND NOT public.org_within_limit(NEW.organization_id, 'max_offcuts') THEN
        RAISE EXCEPTION 'PLAN_LIMIT: Seu plano atingiu o limite permitido. Faça upgrade para continuar.';
      END IF;
      IF TG_TABLE_NAME = 'machine_brands' AND NOT public.org_within_limit(NEW.organization_id, 'max_machines') THEN
        RAISE EXCEPTION 'PLAN_LIMIT: Limite de máquinas cadastradas atingido. Entre em contato para ampliar seu limite.';
      END IF;
    END IF;
  ELSIF NEW.organization_id IS DISTINCT FROM OLD.organization_id AND auth.uid() IS NOT NULL THEN
    RAISE EXCEPTION 'Alteração de empresa não permitida';
  END IF;
  RETURN NEW;
END $$;

UPDATE public.plans SET limits = limits || '{"max_machines":1}'::jsonb WHERE code IN ('teste','basico') AND NOT (limits ? 'max_machines');