-- Pré-verificação somente leitura: Nestor Produção Fase 1.
-- Execute no mesmo Supabase do Nestor, antes de aplicar a migração.
SELECT current_database() AS database_name, current_schema() AS active_schema;
SELECT name, exists_in_schema FROM (
 VALUES ('organizations', to_regclass('public.organizations') IS NOT NULL),
        ('projects', to_regclass('public.projects') IS NOT NULL),
        ('project_pieces', to_regclass('public.project_pieces') IS NOT NULL),
        ('organization_members', to_regclass('public.organization_members') IS NOT NULL),
        ('production_lots', to_regclass('public.production_lots') IS NOT NULL),
        ('production_piece_units', to_regclass('public.production_piece_units') IS NOT NULL),
        ('production_stations', to_regclass('public.production_stations') IS NOT NULL),
        ('production_members', to_regclass('public.production_members') IS NOT NULL),
        ('production_station_access', to_regclass('public.production_station_access') IS NOT NULL),
        ('production_events', to_regclass('public.production_events') IS NOT NULL)
) AS prerequisites(name,exists_in_schema);
SELECT routine, available FROM (
 VALUES ('user_org_id', to_regprocedure('public.user_org_id()') IS NOT NULL),
        ('can_write_org', to_regprocedure('public.can_write_org(uuid)') IS NOT NULL),
        ('has_org_role', to_regprocedure('public.has_org_role(uuid,public.org_role[])') IS NOT NULL)
) AS functions(routine,available);
-- Verificar que projetos e peças possuem organization_id: a RPC depende dessas colunas.
SELECT table_name, column_name FROM information_schema.columns
WHERE table_schema='public'
AND table_name IN ('projects','project_pieces')
AND column_name IN ('organization_id','id','data','quantity')
ORDER BY table_name,column_name;
