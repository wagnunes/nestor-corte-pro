CREATE TABLE public.machine_profile_sets (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE DEFAULT public.user_org_id(),
  profiles jsonb NOT NULL DEFAULT '[]'::jsonb,
  deleted_builtins jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.machine_profile_sets TO authenticated;
GRANT ALL ON public.machine_profile_sets TO service_role;
ALTER TABLE public.machine_profile_sets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org members read profiles" ON public.machine_profile_sets FOR SELECT TO authenticated
  USING (organization_id = public.user_org_id());
CREATE POLICY "org writers insert profiles" ON public.machine_profile_sets FOR INSERT TO authenticated
  WITH CHECK (organization_id = public.user_org_id() AND public.can_write_org(organization_id));
CREATE POLICY "org writers update profiles" ON public.machine_profile_sets FOR UPDATE TO authenticated
  USING (organization_id = public.user_org_id() AND public.can_write_org(organization_id))
  WITH CHECK (organization_id = public.user_org_id() AND public.can_write_org(organization_id));
CREATE TRIGGER trg_machine_profile_sets_updated BEFORE UPDATE ON public.machine_profile_sets
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();