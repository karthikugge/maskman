-- Install only in a dedicated MaskMan project, after schema.sql. No client role grants.
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['mm_accounts','mm_amazon_api','mm_campaigns','mm_products','mm_prices','mm_links','mm_jobs','mm_clicks','mm_commissions','mm_events','mm_callbacks']
 LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM anon,authenticated,PUBLIC',t);
 END LOOP;
END $$;
