CREATE TABLE public.payment_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL DEFAULT public.user_org_id() REFERENCES public.organizations(id) ON DELETE CASCADE,
  uploaded_by uuid NOT NULL DEFAULT auth.uid(),
  amount numeric,
  note text,
  file_path text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  reject_reason text,
  payment_id uuid REFERENCES public.payments(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.payment_receipts TO authenticated;
GRANT ALL ON public.payment_receipts TO service_role;
ALTER TABLE public.payment_receipts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "receipts read" ON public.payment_receipts FOR SELECT TO authenticated
  USING (organization_id = public.user_org_id() OR public.is_platform_admin());
CREATE POLICY "receipts insert" ON public.payment_receipts FOR INSERT TO authenticated
  WITH CHECK (organization_id = public.user_org_id() AND uploaded_by = auth.uid() AND status = 'pending'
    AND reject_reason IS NULL AND payment_id IS NULL
    AND public.has_org_role(organization_id, ARRAY['admin','user']::public.org_role[])
    AND file_path LIKE organization_id::text || '/%');
CREATE POLICY "receipts admin update" ON public.payment_receipts FOR UPDATE TO authenticated
  USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());
CREATE TRIGGER trg_receipts_updated BEFORE UPDATE ON public.payment_receipts
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE POLICY "receipts files insert" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'payment-receipts' AND (storage.foldername(name))[1] = public.user_org_id()::text
    AND public.has_org_role(public.user_org_id(), ARRAY['admin','user']::public.org_role[]));
CREATE POLICY "receipts files read" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'payment-receipts' AND ((storage.foldername(name))[1] = public.user_org_id()::text OR public.is_platform_admin()));