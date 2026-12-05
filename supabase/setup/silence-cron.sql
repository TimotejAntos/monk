-- Silence alarm: every 15 minutes the database asks the monk function "did a PC go quiet?".
-- Run it with: node scripts/run-sql.mjs --ref <ref> --file supabase/setup/silence-cron.sql  (__REF__ is filled in)
-- Run it after .live/config.sql, because it reads cron_secret from monk_config.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
select cron.schedule('monk-silence', '*/15 * * * *', $job$
  select net.http_post(
    url := 'https://__REF__.supabase.co/functions/v1/monk/cron/silence',
    headers := jsonb_build_object(
      'x-cron-secret', (select value from public.monk_config where key = 'cron_secret'),
      'content-type', 'application/json'),
    body := '{}'::jsonb);
$job$);
