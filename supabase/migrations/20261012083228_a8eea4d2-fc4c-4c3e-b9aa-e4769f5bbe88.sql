CREATE TABLE public.shared_scenes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL DEFAULT public.user_org_id() REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid(),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 300),
  scene jsonb NOT NULL,
  share_token uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.shared_scenes TO authenticated;
GRANT ALL ON public.shared_scenes TO service_role;
ALTER TABLE public.shared_scenes ENABLE ROW LEVEL SECURITY;
CREATE POLICY shared_scenes_select ON public.shared_scenes FOR SELECT TO authenticated USING (organization_id = public.user_org_id());
CREATE POLICY shared_scenes_insert ON public.shared_scenes FOR INSERT TO authenticated WITH CHECK (public.can_write_org(organization_id));
CREATE POLICY shared_scenes_update ON public.shared_scenes FOR UPDATE TO authenticated USING (public.can_write_org(organization_id)) WITH CHECK (public.can_write_org(organization_id));
CREATE POLICY shared_scenes_delete ON public.shared_scenes FOR DELETE TO authenticated USING (public.can_write_org(organization_id));
CREATE TRIGGER trg_shared_scenes_org BEFORE INSERT OR UPDATE ON public.shared_scenes FOR EACH ROW EXECUTE FUNCTION public.guard_org_row();
CREATE TRIGGER trg_shared_scenes_updated BEFORE UPDATE ON public.shared_scenes FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE OR REPLACE FUNCTION public.get_shared_scene(p_token uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('name', s.name, 'scene', s.scene, 'updated_at', s.updated_at)
  FROM public.shared_scenes s WHERE s.share_token = p_token;
$$;
REVOKE ALL ON FUNCTION public.get_shared_scene(uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.get_shared_scene(uuid) TO anon, authenticated;