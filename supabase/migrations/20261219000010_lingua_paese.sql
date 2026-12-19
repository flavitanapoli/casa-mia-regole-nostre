-- Lingua e paese (19/12): Accordia anche in spagnolo per famiglie in Argentina.
-- Paese della famiglia → fuso orario e moneta. Lingua per persona (serve anche ai promemoria).
alter table public.families
  add column if not exists country  text not null default 'IT' check (country in ('IT', 'AR')),
  add column if not exists timezone text not null default 'Europe/Rome'
    check (timezone in ('Europe/Rome', 'America/Argentina/Buenos_Aires')),
  add column if not exists currency text not null default 'EUR' check (currency in ('EUR', 'ARS'));
alter table public.members
  add column if not exists language text not null default 'it' check (language in ('it', 'es'));

-- Il genitore sceglie il paese: fuso e moneta seguono.
create or replace function public.set_family_country(p_country text) returns void
language plpgsql security definer set search_path = '' as $$
declare fam uuid := private.my_family_id();
begin
  if fam is null or not private.is_parent() then
    raise exception 'Solo un genitore può scegliere il paese' using errcode = '42501';
  end if;
  if p_country not in ('IT', 'AR') then raise exception 'Paese non valido' using errcode = '22023'; end if;
  update public.families set country = p_country,
    timezone = case p_country when 'AR' then 'America/Argentina/Buenos_Aires' else 'Europe/Rome' end,
    currency = case p_country when 'AR' then 'ARS' else 'EUR' end
   where id = fam;
  perform private.log('paese_cambiato', jsonb_build_object('paese', p_country));
end $$;

-- Ognuno sceglie la propria lingua.
create or replace function public.set_my_language(p_lang text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_lang not in ('it', 'es') then raise exception 'Lingua non valida' using errcode = '22023'; end if;
  update public.members set language = p_lang where user_id = auth.uid();
end $$;

revoke execute on function public.set_family_country(text), public.set_my_language(text) from public, anon;
grant execute on function public.set_family_country(text), public.set_my_language(text) to authenticated;

-- Importi: in pesos le cifre sono circa mille volte più grandi. Si alzano i tetti di controllo
-- (restano limiti di buon senso, non di sicurezza).
do $$
declare spec record; c record;
begin
  for spec in select * from (values
      ('paperwork', 'amount_cents', 0, 2000000000),
      ('theme_nights', 'budget_cents', 0, 100000000),
      ('allowances', 'amount_cents', 0, 100000000),
      ('allowance_payments', 'amount_cents', 1, 100000000),
      ('extra_jobs', 'amount_cents', 0, 100000000),
      ('reimbursements', 'amount_cents', 1, 100000000),
      ('savings_goals', 'target_cents', 1, 2000000000),
      ('savings_goals', 'saved_cents', 0, 2000000000),
      ('budgets', 'monthly_cents', 0, 2000000000),
      ('budget_expenses', 'amount_cents', 1, 2000000000)) as v(tbl, col, lo, hi)
  loop
    for c in select conname from pg_constraint
              where conrelid = format('public.%I', spec.tbl)::regclass and contype = 'c'
                and pg_get_constraintdef(oid) ~ ('\m' || spec.col || '\M\s*(>=|BETWEEN)')
    loop
      execute format('alter table public.%I drop constraint %I', spec.tbl, c.conname);
    end loop;
    execute format('alter table public.%I add constraint %I check (%I between %s and %s)',
                   spec.tbl, spec.tbl || '_' || spec.col || '_range', spec.col, spec.lo, spec.hi);
  end loop;
end $$;

-- Promemoria all'ora locale di ogni famiglia: il cron gira ogni mezz'ora,
-- la mattina parte tra le 7:30 e le 7:59, la sera tra le 19:00 e le 19:29 (ora della famiglia).
drop function if exists public.push_batch(text, text);
create or replace function public.push_batch(p_token text, p_slot text, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; n int; msg text; out jsonb := '[]'::jsonb;
begin
  if not private.cron_token_ok(p_token) then raise exception 'non autorizzato' using errcode = '42501'; end if;
  if p_slot not in ('mattina', 'sera') then raise exception 'fascia non valida'; end if;
  for r in
    select m.id, m.language, (p_now at time zone f.timezone)::date as d
      from public.members m join public.families f on f.id = m.family_id
     where exists (select 1 from public.push_subscriptions s where s.member_id = m.id)
       and case when p_slot = 'mattina'
                then (p_now at time zone f.timezone)::time >= time '07:30' and (p_now at time zone f.timezone)::time < time '08:00'
                else (p_now at time zone f.timezone)::time >= time '19:00' and (p_now at time zone f.timezone)::time < time '19:30' end
       and coalesce((select case when p_slot = 'mattina' then ns.morning else ns.evening end
                     from public.notification_settings ns where ns.member_id = m.id), true)
       and not exists (select 1 from private.push_log l
                        where l.member_id = m.id and l.day = (p_now at time zone f.timezone)::date and l.slot = p_slot)
  loop
    n := private.reminder_count(r.id, p_slot, r.d);
    if n = 0 then continue; end if;
    if r.language = 'es' then
      msg := case
        when p_slot = 'mattina' and n = 1 then '¡Buen día! Hoy tenés una cosa en Accordia.'
        when p_slot = 'mattina' then format('¡Buen día! Hoy tenés %s cosas en Accordia.', n)
        when n = 1 then 'Mañana tenés un vencimiento.'
        else format('Mañana tenés %s vencimientos.', n) end;
    else
      msg := case
        when p_slot = 'mattina' and n = 1 then 'Buongiorno! Oggi hai una cosa in Accordia.'
        when p_slot = 'mattina' then format('Buongiorno! Oggi hai %s cose in Accordia.', n)
        when n = 1 then 'Domani hai una scadenza.'
        else format('Domani hai %s scadenze.', n) end;
    end if;
    insert into private.push_log (member_id, day, slot) values (r.id, r.d, p_slot);
    out := out || coalesce((select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth, 'body', msg))
                            from public.push_subscriptions s where s.member_id = r.id), '[]'::jsonb);
  end loop;
  return out;
end $$;
revoke execute on function public.push_batch(text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.push_batch(text, text, timestamptz) to service_role;

create or replace function public.push_test_targets(p_token text, p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not private.cron_token_ok(p_token) then raise exception 'non autorizzato' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth,
                   'body', case when m.language = 'es' then 'Las notificaciones de Accordia funcionan en este teléfono.'
                                else 'Le notifiche di Accordia funzionano su questo telefono.' end))
                   from public.push_subscriptions s join public.members m on m.id = s.member_id
                   where m.user_id = p_user), '[]'::jsonb);
end $$;

-- Il cron passa da due orari fissi (ora italiana d'inverno) a ogni mezz'ora: decide il fuso della famiglia.
do $outer$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron non attivo: salto (ambiente locale)';
    return;
  end if;
  perform cron.schedule('accordia-mattina', '0,30 * * * *', $job$
    select net.http_post(
      url := 'https://tyolustouisqdfczuaid.supabase.co/functions/v1/promemoria',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-token',
        (select decrypted_secret from vault.decrypted_secrets where name = 'accordia_cron_token')),
      body := '{"slot":"mattina"}'::jsonb, timeout_milliseconds := 30000)
  $job$);
  perform cron.schedule('accordia-sera', '0,30 * * * *', $job$
    select net.http_post(
      url := 'https://tyolustouisqdfczuaid.supabase.co/functions/v1/promemoria',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-token',
        (select decrypted_secret from vault.decrypted_secrets where name = 'accordia_cron_token')),
      body := '{"slot":"sera"}'::jsonb, timeout_milliseconds := 30000)
  $job$);
end $outer$;
