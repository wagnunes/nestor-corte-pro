-- Non-destructive, organization-scoped material name aliases.
-- Existing material_textures RLS applies to this new field without new grants.
ALTER TABLE public.material_textures
  ADD COLUMN IF NOT EXISTS aliases text[] NOT NULL DEFAULT ARRAY[]::text[];
COMMENT ON COLUMN public.material_textures.aliases IS
  'Imported material names explicitly linked to this material texture by an authorized user in the same organization.';
