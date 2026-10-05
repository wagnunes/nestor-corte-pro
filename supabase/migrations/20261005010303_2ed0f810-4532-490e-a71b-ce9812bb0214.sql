ALTER TABLE public.machine_brands
  ADD COLUMN IF NOT EXISTS post_name text,
  ADD COLUMN IF NOT EXISTS post_source text;