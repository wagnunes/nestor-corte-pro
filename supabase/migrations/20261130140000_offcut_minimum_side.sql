-- Piso físico compartilhado com o detector. A área útil mínima e as
-- exigências de fixação acima desse piso são definidas no projeto.
ALTER TABLE public.offcuts
  DROP CONSTRAINT offcuts_width_check,
  DROP CONSTRAINT offcuts_height_check,
  ADD CONSTRAINT offcuts_width_check CHECK (width >= 100),
  ADD CONSTRAINT offcuts_height_check CHECK (height >= 100);
