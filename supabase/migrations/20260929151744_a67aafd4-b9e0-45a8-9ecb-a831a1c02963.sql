CREATE TABLE public.offcuts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  material text NOT NULL,
  thickness numeric NOT NULL,
  width numeric NOT NULL CHECK (width >= 900),
  height numeric NOT NULL CHECK (height >= 900),
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','auto')),
  origin_project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  notes text,
  consumed_at timestamptz,
  consumed_project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.offcuts TO authenticated;
GRANT ALL ON public.offcuts TO service_role;
ALTER TABLE public.offcuts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own offcuts" ON public.offcuts FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE INDEX offcuts_user_idx ON public.offcuts(user_id) WHERE consumed_at IS NULL;
CREATE TRIGGER trg_offcuts_updated BEFORE UPDATE ON public.offcuts FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();