-- Verificação somente leitura após instalação da Fase 1.
SELECT name, present FROM (
 VALUES ('production_lots', to_regclass('public.production_lots') IS NOT NULL),
        ('production_piece_units', to_regclass('public.production_piece_units') IS NOT NULL),
        ('production_stations', to_regclass('public.production_stations') IS NOT NULL),
        ('production_members', to_regclass('public.production_members') IS NOT NULL),
        ('production_station_access', to_regclass('public.production_station_access') IS NOT NULL),
        ('production_events', to_regclass('public.production_events') IS NOT NULL)
) t(name,present);
SELECT table_name,rowsecurity AS rls_enabled
FROM pg_tables WHERE schemaname='public' AND tablename LIKE 'production_%'
ORDER BY tablename;
SELECT proname AS function_name
FROM pg_proc JOIN pg_namespace ns ON ns.oid=pg_proc.pronamespace
WHERE ns.nspname='public' AND proname IN (
 'release_production_lot','manage_production_station','manage_production_member',
 'manage_production_station_access','check_production_station_access_org')
ORDER BY proname;
SELECT table_name,privilege_type,grantee FROM information_schema.role_table_grants
WHERE table_schema='public' AND table_name LIKE 'production_%' AND grantee='authenticated'
ORDER BY table_name,privilege_type;
-- Para obter acesso às novas tabelas pela API REST/PostgREST, pode ser
-- necessário emitir: NOTIFY pgrst, 'reload schema';
