CREATE TABLE public.material_textures (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL,
  name text NOT NULL,
  brand text,
  category text NOT NULL DEFAULT 'outros',
  color_hex text NOT NULL DEFAULT '#c8c8c8',
  texture_path text,
  grain_direction text NOT NULL DEFAULT 'none',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.material_textures TO authenticated;
GRANT ALL ON public.material_textures TO service_role;
ALTER TABLE public.material_textures ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own textures" ON public.material_textures FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE INDEX material_textures_user_name_idx ON public.material_textures (user_id, lower(name));
CREATE TRIGGER trg_material_textures_updated BEFORE UPDATE ON public.material_textures FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE POLICY "textures read own" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'textures' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "textures insert own" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'textures' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "textures update own" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'textures' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "textures delete own" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'textures' AND (storage.foldername(name))[1] = auth.uid()::text);