CREATE TABLE public.machine_brands (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL,
  name text NOT NULL,
  logo_path text,
  profile_names text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, name)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.machine_brands TO authenticated;
GRANT ALL ON public.machine_brands TO service_role;
ALTER TABLE public.machine_brands ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own machine brands" ON public.machine_brands FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE TRIGGER trg_machine_brands_updated BEFORE UPDATE ON public.machine_brands
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE POLICY "own machine logos select" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'machine-logos' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "own machine logos insert" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'machine-logos' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "own machine logos update" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'machine-logos' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "own machine logos delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'machine-logos' AND (storage.foldername(name))[1] = auth.uid()::text);