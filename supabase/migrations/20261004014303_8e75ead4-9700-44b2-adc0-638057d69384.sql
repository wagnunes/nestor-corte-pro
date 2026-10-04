CREATE TABLE public.tool_presets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  tools jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, name)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tool_presets TO authenticated;
GRANT ALL ON public.tool_presets TO service_role;
ALTER TABLE public.tool_presets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own tool presets" ON public.tool_presets FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE TRIGGER trg_tool_presets_updated BEFORE UPDATE ON public.tool_presets
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();