-- Casa mia, regole nostre — Fase 5: promemoria sul telefono
-- Al massimo 2 al giorno per persona (mattina e sera), testo neutro senza dettagli
-- sulla schermata di blocco ("Domani hai una scadenza"), ognuno sceglie se riceverli.
-- Le chiavi di invio stanno nel Vault di Supabase; le legge solo la funzione server
-- con la chiave di servizio, mai il browser.

create table public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null references public.families(id) on delete cascade,
  member_id   uuid not null,
  endpoint    text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh      text not null check (char_length(p256dh) <= 200),
  auth        text not null check (char_length(auth) <= 100),
  created_at  timestamptz not null default now(),
  foreign key (family_id, member_id) references public.members(family_id, id) on delete cascade
);

create table public.notification_settings (
  member_id   uuid primary key,
  family_id   uuid not null references public.families(id) on delete cascade,
  morning     boolean not null default true,
  evening     boolean not null default true,
  updated_at  timestamptz not null default now(),
  foreign key (family_id, member_id) references public.members(family_id, id) on delete cascade
);

-- Registro degli invii: la chiave primaria garantisce al massimo un invio per fascia al giorno.
create table private.push_log (
  member_id  uuid not null references public.members(id) on delete cascade,
  day        date not null,
  slot       text not null check (slot in ('mattina', 'sera')),
  primary key (member_id, day, slot)
);
alter table private.push_log enable row level security;

alter table public.push_subscriptions enable row level security;
alter table public.notification_settings enable row level security;
revoke all on public.push_subscriptions, public.notification_settings from anon;

create policy "notifiche: vedo i miei telefoni" on public.push_subscriptions
  for select to authenticated using (member_id = private.my_member_id());
create policy "notifiche: tolgo i miei telefoni" on public.push_subscriptions
  for delete to authenticated using (member_id = private.my_member_id());
revoke insert, update on public.push_subscriptions from authenticated;

create policy "preferenze notifiche: le mie" on public.notification_settings
  for all to authenticated
  using (member_id = private.my_member_id())
  with check (member_id = private.my_member_id() and family_id = private.my_family_id());

-- Registra questo telefono. Se lo stesso browser era di un altro utente, passa a me.
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = '' as $$
declare me public.members; n int;
begin
  select * into me from public.members where user_id = auth.uid();
  if not found then raise exception 'Non fai parte di nessuna famiglia' using errcode = '42501'; end if;
  select count(*) into n from public.push_subscriptions where member_id = me.id;
  if n >= 5 then raise exception 'Hai già 5 telefoni registrati: togline uno' using errcode = 'P0001'; end if;
  delete from public.push_subscriptions where endpoint = p_endpoint;
  insert into public.push_subscriptions (family_id, member_id, endpoint, p256dh, auth)
    values (me.family_id, me.id, p_endpoint, p_p256dh, p_auth);
end $$;

-- Chiave pubblica per iscriversi (pubblica per definizione).
create or replace function public.push_public_key() returns text
language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'accordia_vapid_public'
$$;

-- Quante cose ha una persona in una fascia. Solo conteggi: nessun dettaglio esce dal database.
create or replace function private.reminder_count(p_member uuid, p_slot text, p_day date) returns int
language plpgsql stable security definer set search_path = '' as $$
declare m public.members; n int := 0; k int;
begin
  select * into m from public.members where id = p_member;
  if p_slot = 'mattina' then
    select count(*) into k from public.agenda_items a
     where a.family_id = m.family_id and a.day = p_day and not a.done
       and (a.concerns_member_id = m.id or a.concerns_member_id is null
            or (m.role = 'parent' and a.driver_member_id = m.id));
    n := n + k;
    select count(*) into k from public.responsibilities r
     where r.family_id = m.family_id and r.active
       and private.rotation_pick(r.rotation, r.rotation_start, r.frequency, p_day) = m.id
       and not exists (select 1 from public.responsibility_done d
                       where d.responsibility_id = r.id
                         and d.period_start = private.period_start(r.frequency, p_day));
    n := n + k;
    select count(*) into k from public.tidy_tasks t
     where t.family_id = m.family_id and t.active
       and private.rotation_pick(t.rotation, t.rotation_start, t.frequency, p_day) = m.id;
    n := n + k;
    if m.role = 'parent' then
      select count(*) into k from public.tidy_runs r where r.family_id = m.family_id and r.status = 'in_attesa';
      n := n + k;
      select count(*) into k from public.extra_jobs j where j.family_id = m.family_id and j.status in ('proposto', 'fatto');
      n := n + k;
    end if;
  else
    select count(*) into k from public.agenda_items a
     where a.family_id = m.family_id and a.day = p_day + 1 and not a.done
       and a.kind in ('verifica', 'scadenza', 'materiale')
       and (a.concerns_member_id = m.id or (m.role = 'parent' and a.concerns_member_id is null));
    n := n + k;
    if m.role = 'parent' then
      select count(*) into k from public.paperwork p
       where p.family_id = m.family_id and p.done_at is null and p.due_on = p_day + 1;
      n := n + k;
    end if;
  end if;
  return n;
end $$;

-- Usate solo dalla funzione server "promemoria" (chiave di servizio + gettone del cron).
create or replace function private.cron_token_ok(p_token text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_token is not null and length(p_token) >= 32 and p_token = (
    select decrypted_secret from vault.decrypted_secrets where name = 'accordia_cron_token')
$$;

create or replace function public.push_keys(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not private.cron_token_ok(p_token) then raise exception 'non autorizzato' using errcode = '42501'; end if;
  return jsonb_build_object(
    'public', (select decrypted_secret from vault.decrypted_secrets where name = 'accordia_vapid_public'),
    'private', (select decrypted_secret from vault.decrypted_secrets where name = 'accordia_vapid_private'));
end $$;

create or replace function public.push_set_keys(p_token text, p_public text, p_private text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.cron_token_ok(p_token) then raise exception 'non autorizzato' using errcode = '42501'; end if;
  if exists (select 1 from vault.secrets where name = 'accordia_vapid_public') then return; end if;
  perform vault.create_secret(p_public, 'accordia_vapid_public');
  perform vault.create_secret(p_private, 'accordia_vapid_private');
end $$;

-- Prepara i messaggi di una fascia e segna l'invio (al massimo uno per fascia al giorno).
create or replace function public.push_batch(p_token text, p_slot text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d date := (now() at time zone 'Europe/Rome')::date; r record; n int; msg text; out jsonb := '[]'::jsonb;
begin
  if not private.cron_token_ok(p_token) then raise exception 'non autorizzato' using errcode = '42501'; end if;
  if p_slot not in ('mattina', 'sera') then raise exception 'fascia non valida'; end if;
  for r in
    select m.id from public.members m
     where exists (select 1 from public.push_subscriptions s where s.member_id = m.id)
       and coalesce((select case when p_slot = 'mattina' then ns.morning else ns.evening end
                     from public.notification_settings ns where ns.member_id = m.id), true)
       and not exists (select 1 from private.push_log l where l.member_id = m.id and l.day = d and l.slot = p_slot)
  loop
    n := private.reminder_count(r.id, p_slot, d);
    if n = 0 then continue; end if;
    msg := case
      when p_slot = 'mattina' and n = 1 then 'Buongiorno! Oggi hai una cosa in Accordia.'
      when p_slot = 'mattina' then format('Buongiorno! Oggi hai %s cose in Accordia.', n)
      when n = 1 then 'Domani hai una scadenza.'
      else format('Domani hai %s scadenze.', n) end;
    insert into private.push_log (member_id, day, slot) values (r.id, d, p_slot);
    out := out || coalesce((select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth, 'body', msg))
                            from public.push_subscriptions s where s.member_id = r.id), '[]'::jsonb);
  end loop;
  return out;
end $$;

-- Messaggio di prova solo ai telefoni di chi lo chiede.
create or replace function public.push_test_targets(p_token text, p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not private.cron_token_ok(p_token) then raise exception 'non autorizzato' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth,
                   'body', 'Le notifiche di Accordia funzionano su questo telefono.'))
                   from public.push_subscriptions s join public.members m on m.id = s.member_id
                   where m.user_id = p_user), '[]'::jsonb);
end $$;

create or replace function public.push_drop(p_token text, p_endpoint text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.cron_token_ok(p_token) then raise exception 'non autorizzato' using errcode = '42501'; end if;
  delete from public.push_subscriptions where endpoint = p_endpoint;
end $$;

create or replace function public.push_service_token() returns text
language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'accordia_cron_token'
$$;
revoke execute on function public.push_service_token() from public, anon, authenticated;
grant execute on function public.push_service_token() to service_role;

revoke execute on function public.save_push_subscription(text, text, text), public.push_public_key(),
  public.push_keys(text), public.push_set_keys(text, text, text), public.push_batch(text, text),
  public.push_test_targets(text, uuid), public.push_drop(text, text) from public, anon, authenticated;
grant execute on function public.save_push_subscription(text, text, text), public.push_public_key() to authenticated;
grant execute on function public.push_keys(text), public.push_set_keys(text, text, text), public.push_batch(text, text),
  public.push_test_targets(text, uuid), public.push_drop(text, text) to service_role;
revoke execute on function private.reminder_count(uuid, text, date), private.cron_token_ok(text) from public, authenticated;
