-- Fase 5b: invio automatico dei promemoria (solo sul progetto Supabase, non nei test locali).
-- Mattina 07:30 e sera 19:00 ora italiana d'inverno (06:30 e 18:00 UTC; d'estate un'ora dopo).
-- Il gettone del cron è generato qui e resta nel Vault: non passa mai in chat né nel codice.
do $outer$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    raise notice 'pg_cron non disponibile: salto (ambiente locale)';
    return;
  end if;
  create extension if not exists pg_net with schema extensions;
  create extension if not exists pg_cron;
  if not exists (select 1 from vault.secrets where name = 'accordia_cron_token') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'accordia_cron_token');
  end if;
  perform cron.schedule('accordia-mattina', '30 6 * * *', $job$
    select net.http_post(
      url := 'https://tyolustouisqdfczuaid.supabase.co/functions/v1/promemoria',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-token',
        (select decrypted_secret from vault.decrypted_secrets where name = 'accordia_cron_token')),
      body := '{"slot":"mattina"}'::jsonb, timeout_milliseconds := 30000)
  $job$);
  perform cron.schedule('accordia-sera', '0 18 * * *', $job$
    select net.http_post(
      url := 'https://tyolustouisqdfczuaid.supabase.co/functions/v1/promemoria',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-token',
        (select decrypted_secret from vault.decrypted_secrets where name = 'accordia_cron_token')),
      body := '{"slot":"sera"}'::jsonb, timeout_milliseconds := 30000)
  $job$);
end $outer$;
