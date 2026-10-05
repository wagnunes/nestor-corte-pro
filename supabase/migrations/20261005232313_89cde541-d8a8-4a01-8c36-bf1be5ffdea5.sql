
CREATE TYPE public.org_role AS ENUM ('admin','user','viewer');
CREATE TYPE public.subscription_status AS ENUM ('TRIAL','ACTIVE','PAST_DUE','CANCELED','EXPIRED','SUSPENDED');

CREATE TABLE public.plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  description text,
  monthly_price numeric,
  yearly_price numeric,
  limits jsonb NOT NULL DEFAULT '{}'::jsonb,
  features jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'active',
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.platform_settings (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  trial_days int NOT NULL DEFAULT 14,
  trial_plan_code text NOT NULL DEFAULT 'teste',
  cancel_policy text NOT NULL DEFAULT 'end_of_period',
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  document text, email text, phone text,
  status text NOT NULL DEFAULT 'active',
  plan_id uuid REFERENCES public.plans(id),
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.profiles (
  user_id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text, email text,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.organization_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL UNIQUE,
  role public.org_role NOT NULL DEFAULT 'user',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.platform_admins (
  user_id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL UNIQUE REFERENCES public.organizations(id) ON DELETE CASCADE,
  plan_id uuid REFERENCES public.plans(id),
  status public.subscription_status NOT NULL DEFAULT 'TRIAL',
  billing_cycle text,
  started_at timestamptz NOT NULL DEFAULT now(),
  current_period_end timestamptz,
  expires_at timestamptz,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  gateway text, gateway_customer_id text, gateway_subscription_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  subscription_id uuid REFERENCES public.subscriptions(id) ON DELETE SET NULL,
  amount numeric, currency text DEFAULT 'BRL',
  status text NOT NULL DEFAULT 'pending',
  method text, gateway text, gateway_payment_id text,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.gateway_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gateway text NOT NULL,
  event_id text NOT NULL,
  event_type text NOT NULL,
  payload jsonb NOT NULL,
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (gateway, event_id)
);
CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid,
  organization_id uuid REFERENCES public.organizations(id) ON DELETE SET NULL,
  action text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_org_idx ON public.audit_logs(organization_id, created_at DESC);

-- Grants (writes on control tables happen only through security definer functions or the server admin client)
GRANT SELECT ON public.plans, public.platform_settings, public.organizations, public.profiles,
  public.organization_members, public.platform_admins, public.subscriptions, public.payments, public.audit_logs TO authenticated;
GRANT UPDATE (name, document, email, phone) ON public.organizations TO authenticated;
GRANT UPDATE (name) ON public.profiles TO authenticated;
GRANT ALL ON public.plans, public.platform_settings, public.organizations, public.profiles, public.organization_members,
  public.platform_admins, public.subscriptions, public.payments, public.gateway_events, public.audit_logs TO service_role;

ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gateway_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Helper functions
CREATE OR REPLACE FUNCTION public.is_platform_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = auth.uid()) $$;

CREATE OR REPLACE FUNCTION public.user_org_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT organization_id FROM public.organization_members WHERE user_id = auth.uid() $$;

CREATE OR REPLACE FUNCTION public.has_org_role(_org uuid, _roles public.org_role[]) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT EXISTS (SELECT 1 FROM public.organization_members WHERE user_id = auth.uid() AND organization_id = _org AND role = ANY(_roles)) $$;

CREATE OR REPLACE FUNCTION public.effective_subscription_status(_org uuid) RETURNS public.subscription_status
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$
  SELECT CASE
    WHEN s.id IS NULL THEN 'EXPIRED'::public.subscription_status
    WHEN s.status IN ('TRIAL','ACTIVE','PAST_DUE','CANCELED') AND s.expires_at IS NOT NULL AND s.expires_at < now() THEN 'EXPIRED'::public.subscription_status
    ELSE s.status END
  FROM (SELECT 1) x LEFT JOIN public.subscriptions s ON s.organization_id = _org
$$;

CREATE OR REPLACE FUNCTION public.org_has_access(_org uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$
  SELECT EXISTS (SELECT 1 FROM public.organizations o WHERE o.id = _org AND o.status = 'active')
     AND public.effective_subscription_status(_org) IN ('TRIAL','ACTIVE','PAST_DUE','CANCELED')
$$;

CREATE OR REPLACE FUNCTION public.can_write_org(_org uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT public.has_org_role(_org, ARRAY['admin','user']::public.org_role[]) AND public.org_has_access(_org) $$;

CREATE OR REPLACE FUNCTION public.org_limit(_org uuid, _key text) RETURNS int
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT NULLIF(p.limits ->> _key, '')::int FROM public.subscriptions s JOIN public.plans p ON p.id = s.plan_id WHERE s.organization_id = _org $$;

CREATE OR REPLACE FUNCTION public.org_within_limit(_org uuid, _key text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS
$$
DECLARE lim int := public.org_limit(_org, _key); used int;
BEGIN
  IF lim IS NULL THEN RETURN true; END IF;
  IF _key = 'max_users' THEN SELECT count(*) INTO used FROM public.organization_members WHERE organization_id = _org;
  ELSIF _key = 'max_projects' THEN SELECT count(*) INTO used FROM public.projects WHERE organization_id = _org;
  ELSIF _key = 'max_offcuts' THEN SELECT count(*) INTO used FROM public.offcuts WHERE organization_id = _org AND consumed_at IS NULL;
  ELSE RETURN true; END IF;
  RETURN used < lim;
END $$;

CREATE OR REPLACE FUNCTION public.log_event(_action text, _details jsonb DEFAULT '{}'::jsonb) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS
$$ INSERT INTO public.audit_logs(user_id, organization_id, action, details) VALUES (auth.uid(), public.user_org_id(), left(_action, 80), coalesce(_details,'{}'::jsonb)) $$;

-- Provisioning: creates company + trial subscription for a user without one
CREATE OR REPLACE FUNCTION public.provision_user(_user uuid, _email text, _org_name text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS
$$
DECLARE org uuid; st public.platform_settings; pl uuid;
BEGIN
  SELECT organization_id INTO org FROM public.organization_members WHERE user_id = _user;
  IF org IS NOT NULL THEN RETURN org; END IF;
  SELECT * INTO st FROM public.platform_settings WHERE id = 1;
  SELECT id INTO pl FROM public.plans WHERE code = coalesce(st.trial_plan_code, 'teste');
  INSERT INTO public.organizations(name, email, plan_id, expires_at)
    VALUES (coalesce(nullif(_org_name,''), 'Minha empresa'), _email, pl, now() + make_interval(days => coalesce(st.trial_days, 14)))
    RETURNING id INTO org;
  INSERT INTO public.organization_members(organization_id, user_id, role) VALUES (org, _user, 'admin');
  INSERT INTO public.profiles(user_id, organization_id, email) VALUES (_user, org, _email)
    ON CONFLICT (user_id) DO UPDATE SET organization_id = EXCLUDED.organization_id;
  INSERT INTO public.subscriptions(organization_id, plan_id, status, expires_at)
    VALUES (org, pl, 'TRIAL', now() + make_interval(days => coalesce(st.trial_days, 14)));
  INSERT INTO public.audit_logs(user_id, organization_id, action) VALUES (_user, org, 'organization.created');
  RETURN org;
END $$;
REVOKE ALL ON FUNCTION public.provision_user(uuid, text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.ensure_my_org() RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS
$$
DECLARE em text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  SELECT email INTO em FROM auth.users WHERE id = auth.uid();
  RETURN public.provision_user(auth.uid(), em, split_part(coalesce(em,''), '@', 1));
END $$;
REVOKE ALL ON FUNCTION public.ensure_my_org() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_my_org() TO authenticated;
REVOKE ALL ON FUNCTION public.log_event(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_event(text, jsonb) TO authenticated;

-- Policies on control tables
CREATE POLICY "plans readable" ON public.plans FOR SELECT TO authenticated USING (true);
CREATE POLICY "settings readable" ON public.platform_settings FOR SELECT TO authenticated USING (true);
CREATE POLICY "org members read org" ON public.organizations FOR SELECT TO authenticated USING (id = public.user_org_id() OR public.is_platform_admin());
CREATE POLICY "org admin updates org" ON public.organizations FOR UPDATE TO authenticated
  USING (public.has_org_role(id, ARRAY['admin']::public.org_role[])) WITH CHECK (public.has_org_role(id, ARRAY['admin']::public.org_role[]));
CREATE POLICY "profiles read" ON public.profiles FOR SELECT TO authenticated USING (organization_id = public.user_org_id() OR public.is_platform_admin());
CREATE POLICY "profiles self update" ON public.profiles FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "members read" ON public.organization_members FOR SELECT TO authenticated USING (organization_id = public.user_org_id() OR public.is_platform_admin());
CREATE POLICY "platform admins read self" ON public.platform_admins FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_platform_admin());
CREATE POLICY "subscriptions read" ON public.subscriptions FOR SELECT TO authenticated USING (organization_id = public.user_org_id() OR public.is_platform_admin());
CREATE POLICY "payments read" ON public.payments FOR SELECT TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['admin']::public.org_role[]) OR public.is_platform_admin());
CREATE POLICY "audit read" ON public.audit_logs FOR SELECT TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['admin']::public.org_role[]) OR public.is_platform_admin());

CREATE TRIGGER trg_plans_updated BEFORE UPDATE ON public.plans FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_orgs_updated BEFORE UPDATE ON public.organizations FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_profiles_updated BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_members_updated BEFORE UPDATE ON public.organization_members FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_subs_updated BEFORE UPDATE ON public.subscriptions FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Seed plans & settings (values intentionally empty; editable by super admin)
INSERT INTO public.platform_settings(id) VALUES (1);
INSERT INTO public.plans(code, name, description, limits, features, sort_order) VALUES
 ('teste','Plano Teste','Acesso temporário para avaliação.','{"max_users":2,"max_projects":20}','{"nesting":true,"cnc_export":true,"reports":true,"pen_marking":true}',0),
 ('basico','Plano Básico','Para pequenas operações.','{"max_users":2,"max_projects":100}','{"nesting":true,"cnc_export":true,"reports":false,"pen_marking":false}',1),
 ('profissional','Plano Profissional','Para operações maiores.','{"max_users":5}','{"nesting":true,"cnc_export":true,"reports":true,"pen_marking":true}',2),
 ('empresarial','Plano Empresarial','Para empresas com mais usuários.','{}','{"nesting":true,"cnc_export":true,"reports":true,"pen_marking":true,"admin":true}',3);

-- Provision existing users
DO $$
DECLARE u record; org uuid; ent uuid;
BEGIN
  SELECT id INTO ent FROM public.plans WHERE code = 'empresarial';
  FOR u IN SELECT id, email FROM auth.users LOOP
    org := public.provision_user(u.id, u.email, CASE WHEN u.email = 'wagner.golrep@gmail.com' THEN 'Nestor (Proprietário)' ELSE split_part(u.email,'@',1) END);
    IF u.email = 'wagner.golrep@gmail.com' THEN
      INSERT INTO public.platform_admins(user_id) VALUES (u.id) ON CONFLICT DO NOTHING;
      UPDATE public.organizations SET plan_id = ent, expires_at = NULL WHERE id = org;
      UPDATE public.subscriptions SET plan_id = ent, status = 'ACTIVE', expires_at = NULL WHERE organization_id = org;
    END IF;
  END LOOP;
END $$;

-- Add organization_id to data tables, backfill, protect
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['projects','project_pieces','nesting_results','offcuts','material_textures','machine_brands','tool_presets'] LOOP
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE', t);
    EXECUTE format('UPDATE public.%I d SET organization_id = m.organization_id FROM public.organization_members m WHERE m.user_id = d.user_id', t);
    EXECUTE format('DELETE FROM public.%I WHERE organization_id IS NULL', t);
    EXECUTE format('ALTER TABLE public.%I ALTER COLUMN organization_id SET DEFAULT public.user_org_id(), ALTER COLUMN organization_id SET NOT NULL', t);
    EXECUTE format('CREATE INDEX %I ON public.%I(organization_id)', t || '_org_idx', t);
  END LOOP;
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
    END IF;
  ELSIF NEW.organization_id IS DISTINCT FROM OLD.organization_id AND auth.uid() IS NOT NULL THEN
    RAISE EXCEPTION 'Alteração de empresa não permitida';
  END IF;
  RETURN NEW;
END $$;

DO $$
DECLARE t text; pol record;
BEGIN
  FOREACH t IN ARRAY ARRAY['projects','project_pieces','nesting_results','offcuts','material_textures','machine_brands','tool_presets'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.guard_org_row()', 'trg_' || t || '_org', t);
    FOR pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = t LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', pol.policyname, t);
    END LOOP;
    EXECUTE format('CREATE POLICY "org read" ON public.%I FOR SELECT TO authenticated USING (organization_id = public.user_org_id() OR public.is_platform_admin())', t);
    EXECUTE format('CREATE POLICY "org insert" ON public.%I FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() AND organization_id = public.user_org_id() AND public.can_write_org(organization_id))', t);
    EXECUTE format('CREATE POLICY "org update" ON public.%I FOR UPDATE TO authenticated USING (organization_id = public.user_org_id() AND public.can_write_org(organization_id)) WITH CHECK (organization_id = public.user_org_id())', t);
    EXECUTE format('CREATE POLICY "org delete" ON public.%I FOR DELETE TO authenticated USING (organization_id = public.user_org_id() AND public.can_write_org(organization_id))', t);
  END LOOP;
END $$;

REVOKE ALL ON FUNCTION public.guard_org_row() FROM PUBLIC, anon, authenticated;
