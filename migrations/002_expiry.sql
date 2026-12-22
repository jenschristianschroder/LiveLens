-- Neon compute setting cron.database_name must be neondb.
CREATE EXTENSION IF NOT EXISTS pg_cron;
SELECT cron.schedule('expire-demo-usage', '* * * * *',
  $$DELETE FROM public.demo_usage WHERE bucket <= now() - interval '24 hours'$$);
