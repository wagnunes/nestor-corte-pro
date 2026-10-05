DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['is_platform_admin()','user_org_id()','has_org_role(uuid, public.org_role[])','effective_subscription_status(uuid)','org_has_access(uuid)','can_write_org(uuid)','org_limit(uuid, text)','org_within_limit(uuid, text)','ensure_my_org()','log_event(text, jsonb)'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.' || f || ' FROM PUBLIC, anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.' || f || ' TO authenticated, service_role';
  END LOOP;
  EXECUTE 'REVOKE ALL ON FUNCTION public.provision_user(uuid, text, text) FROM PUBLIC, anon, authenticated';
  EXECUTE 'REVOKE ALL ON FUNCTION public.guard_org_row() FROM PUBLIC, anon, authenticated';
END $$;
REVOKE EXECUTE ON FUNCTION public.org_limit(uuid, text) FROM authenticated;
