-- Casa mia, regole nostre — Fase 1
-- Famiglie, membri, inviti, PIN area genitori, agenda (Oggi/Settimana),
-- cose da firmare o pagare, lista della spesa, accordi + Parliamone, registro attività.
--
-- Principi:
--  * ogni tabella ha family_id e Row Level Security attiva;
--  * un utente appartiene a una sola famiglia;
--  * un adolescente vede le cose di famiglia e quelle che lo riguardano, mai quelle
--    private dei genitori o dei fratelli;
--  * le operazioni delicate (inviti, rimozioni, accordi) passano da funzioni lato server
--    che controllano ruolo e sblocco PIN: mai fidarsi del browser.

create extension if not exists pgcrypto with schema extensions;

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------------------
-- Tabelle
-- ---------------------------------------------------------------------------

create table public.families (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 60),
  created_at  timestamptz not null default now()
);

create table public.members (
  id            uuid primary key default gen_random_uuid(),
  family_id     uuid not null references public.families(id) on delete cascade,
  user_id       uuid not null unique references auth.users(id) on delete cascade,
  display_name  text not null check (char_length(btrim(display_name)) between 1 and 40),
  role          text not null check (role in ('parent', 'teen')),
  birth_year    int  check (birth_year between 1900 and 2100),
  color         text not null default '#7c3aed' check (color ~ '^#[0-9a-fA-F]{6}$'),
  is_admin      boolean not null default false,
  created_at    timestamptz not null default now(),
  unique (family_id, id)
);
create index on public.members (family_id);

-- PIN dell'area genitori: mai leggibile dal client, solo tramite funzioni.
create table private.parent_pins (
  member_id        uuid primary key references public.members(id) on delete cascade,
  pin_hash         text not null,
  failed_attempts  int not null default 0,
  locked_until     timestamptz,
  unlocked_until   timestamptz
);

create table public.invites (
  id            uuid primary key default gen_random_uuid(),
  family_id     uuid not null references public.families(id) on delete cascade,
  code_hash     text not null unique,
  role          text not null check (role in ('parent', 'teen')),
  display_name  text not null check (char_length(btrim(display_name)) between 1 and 40),
  created_by    uuid references public.members(id) on delete set null,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null,
  used_at       timestamptz,
  used_by       uuid references public.members(id) on delete set null,
  revoked_at    timestamptz
);
create index on public.invites (family_id);

create table private.invite_attempts (
  user_id  uuid not null,
  at       timestamptz not null default now()
);
create index on private.invite_attempts (user_id, at);

-- Oggi e Settimana: impegni, scadenze, verifiche.
create table public.agenda_items (
  id                  uuid primary key default gen_random_uuid(),
  family_id           uuid not null references public.families(id) on delete cascade,
  title               text not null check (char_length(btrim(title)) between 1 and 120),
  notes               text check (char_length(notes) <= 500),
  kind                text not null default 'impegno'
                      check (kind in ('impegno', 'scadenza', 'verifica', 'altro')),
  day                 date not null,
  at_time             time,
  concerns_member_id  uuid,      -- null = tutta la famiglia
  driver_member_id    uuid,      -- chi accompagna
  done                boolean not null default false,
  created_by          uuid references public.members(id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  foreign key (family_id, concerns_member_id)
    references public.members(family_id, id) on delete cascade,
  foreign key (family_id, driver_member_id)
    references public.members(family_id, id) on delete set null (driver_member_id)
);
create index on public.agenda_items (family_id, day);

-- Cose da firmare o pagare (le gestiscono i genitori).
create table public.paperwork (
  id                  uuid primary key default gen_random_uuid(),
  family_id           uuid not null references public.families(id) on delete cascade,
  title               text not null check (char_length(btrim(title)) between 1 and 120),
  kind                text not null check (kind in ('firma', 'pagamento')),
  amount_cents        int check (amount_cents between 0 and 10000000),
  due_on              date,
  concerns_member_id  uuid,
  done_at             timestamptz,
  done_by             uuid references public.members(id) on delete set null,
  created_by          uuid references public.members(id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  foreign key (family_id, concerns_member_id)
    references public.members(family_id, id) on delete cascade
);
create index on public.paperwork (family_id, due_on);

create table public.shopping_items (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null references public.families(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  department  text not null default 'altro' check (department in
              ('frutta_verdura', 'carne_pesce', 'latte_uova', 'pane_dispensa',
               'surgelati', 'bevande', 'casa_pulizia', 'igiene', 'altro')),
  checked     boolean not null default false,
  created_by  uuid references public.members(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index on public.shopping_items (family_id);

create table public.agreements (
  id                  uuid primary key default gen_random_uuid(),
  family_id           uuid not null references public.families(id) on delete cascade,
  title               text not null check (char_length(btrim(title)) between 1 and 120),
  what                text not null default '' check (char_length(what) <= 1000),
  why                 text not null default '' check (char_length(why) <= 1000),
  consequences        text not null default '' check (char_length(consequences) <= 1000),
  review_on           date,
  concerns_member_id  uuid,      -- null = vale per tutti
  status              text not null default 'attivo' check (status in ('attivo', 'archiviato')),
  version             int not null default 1,
  created_by          uuid references public.members(id) on delete set null,
  updated_by          uuid references public.members(id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  foreign key (family_id, concerns_member_id)
    references public.members(family_id, id) on delete cascade
);
create index on public.agreements (family_id);

create table public.agreement_versions (
  id            uuid primary key default gen_random_uuid(),
  agreement_id  uuid not null references public.agreements(id) on delete cascade,
  family_id     uuid not null references public.families(id) on delete cascade,
  version       int not null,
  snapshot      jsonb not null,
  changed_by    uuid references public.members(id) on delete set null,
  changed_at    timestamptz not null default now()
);
create index on public.agreement_versions (agreement_id);

-- "Parliamone": proposta di revisione, risposta attesa entro 24 ore.
create table public.agreement_proposals (
  id            uuid primary key default gen_random_uuid(),
  family_id     uuid not null references public.families(id) on delete cascade,
  agreement_id  uuid references public.agreements(id) on delete cascade, -- null = nuovo accordo
  proposed_by   uuid not null references public.members(id) on delete cascade,
  body          text not null check (char_length(btrim(body)) between 1 and 1000),
  status        text not null default 'aperta'
                check (status in ('aperta', 'accettata', 'rifiutata', 'parliamone_a_voce')),
  response      text check (char_length(response) <= 1000),
  responded_by  uuid references public.members(id) on delete set null,
  responded_at  timestamptz,
  respond_by    timestamptz not null default (now() + interval '24 hours'),
  created_at    timestamptz not null default now()
);
create index on public.agreement_proposals (family_id);

create table public.audit_log (
  id               bigint generated always as identity primary key,
  family_id        uuid not null references public.families(id) on delete cascade,
  actor_member_id  uuid references public.members(id) on delete set null,
  action           text not null,
  details          jsonb not null default '{}'::jsonb,
  created_at       timestamptz not null default now()
);
create index on public.audit_log (family_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Funzioni di supporto (schema private: non esposte dall'API)
-- ---------------------------------------------------------------------------

create or replace function private.my_member_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select m.id from public.members m where m.user_id = auth.uid()
$$;

create or replace function private.my_family_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select m.family_id from public.members m where m.user_id = auth.uid()
$$;

create or replace function private.is_parent() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select m.role = 'parent' from public.members m where m.user_id = auth.uid()), false)
$$;

-- Vero se il genitore ha inserito il PIN negli ultimi minuti.
create or replace function private.parent_unlocked() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select p.unlocked_until > now()
    from private.parent_pins p
    join public.members m on m.id = p.member_id
    where m.user_id = auth.uid() and m.role = 'parent'
  ), false)
$$;

create or replace function private.log(p_action text, p_details jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_log (family_id, actor_member_id, action, details)
  select m.family_id, m.id, p_action, coalesce(p_details, '{}'::jsonb)
  from public.members m where m.user_id = auth.uid()
$$;

-- Limite anti-abuso: massimo 60 inserimenti al minuto per utente e per tabella.
create or replace function private.rate_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  execute format(
    'select count(*) from %I.%I where created_by = $1 and created_at > now() - interval ''1 minute''',
    tg_table_schema, tg_table_name)
  into n using new.created_by;
  if n >= 60 then
    raise exception 'Troppi inserimenti in poco tempo, riprova tra un minuto' using errcode = 'P0001';
  end if;
  return new;
end $$;

create or replace function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Imposta family_id e created_by dal server: il client non può falsificarli.
create or replace function private.stamp_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.family_id := private.my_family_id();
  if new.family_id is null then
    raise exception 'Non fai parte di nessuna famiglia' using errcode = '42501';
  end if;
  new.created_by := private.my_member_id();
  return new;
end $$;

grant execute on all functions in schema private to authenticated;

-- ---------------------------------------------------------------------------
-- Trigger
-- ---------------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['agenda_items', 'paperwork', 'shopping_items', 'agreements'] loop
    execute format('create trigger stamp_owner before insert on public.%I
                    for each row execute function private.stamp_owner()', t);
    execute format('create trigger rate_limit before insert on public.%I
                    for each row execute function private.rate_limit()', t);
    execute format('create trigger touch_updated_at before update on public.%I
                    for each row execute function private.touch_updated_at()', t);
  end loop;
end $$;

-- Le proposte "Parliamone": family_id e autore dal server.
create or replace function private.stamp_proposal() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  new.family_id := private.my_family_id();
  new.proposed_by := private.my_member_id();
  if new.family_id is null then
    raise exception 'Non fai parte di nessuna famiglia' using errcode = '42501';
  end if;
  new.status := 'aperta';
  new.response := null; new.responded_by := null; new.responded_at := null;
  new.respond_by := now() + interval '24 hours';
  select count(*) into n from public.agreement_proposals
   where proposed_by = new.proposed_by and created_at > now() - interval '1 day';
  if n >= 20 then
    raise exception 'Hai già fatto molte proposte oggi' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger stamp_proposal before insert on public.agreement_proposals
  for each row execute function private.stamp_proposal();

-- Nessuno può spostare righe in un'altra famiglia o cambiarne l'autore.
create or replace function private.freeze_ownership() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.family_id is distinct from old.family_id then
    raise exception 'family_id non modificabile' using errcode = '42501';
  end if;
  if new.created_by is distinct from old.created_by then
    raise exception 'created_by non modificabile' using errcode = '42501';
  end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['agenda_items', 'paperwork', 'shopping_items', 'agreements'] loop
    execute format('create trigger freeze_ownership before update on public.%I
                    for each row execute function private.freeze_ownership()', t);
  end loop;
end $$;

-- Un adolescente può solo segnare come fatto ciò che lo riguarda, non riscriverlo.
create or replace function private.teen_agenda_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.is_parent() then return new; end if;
  if new.created_by is distinct from private.my_member_id() then
    -- non creato da lui: può cambiare solo "done"
    if (new.title, new.notes, new.kind, new.day, new.at_time,
        new.concerns_member_id, new.driver_member_id)
       is distinct from
       (old.title, old.notes, old.kind, old.day, old.at_time,
        old.concerns_member_id, old.driver_member_id) then
      raise exception 'Puoi solo segnarlo come fatto' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger teen_agenda_guard before update on public.agenda_items
  for each row execute function private.teen_agenda_guard();

-- Pagamenti e firme: chi e quando l'ha fatto lo mette il server.
create or replace function private.paperwork_done() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.done_at is not null and old.done_at is null then
    new.done_at := now();
    new.done_by := private.my_member_id();
  elsif new.done_at is null then
    new.done_by := null;
  end if;
  return new;
end $$;
create trigger paperwork_done before update on public.paperwork
  for each row execute function private.paperwork_done();

-- Storico versioni degli accordi.
create or replace function private.agreement_history() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (new.title, new.what, new.why, new.consequences, new.review_on,
      new.concerns_member_id, new.status)
     is distinct from
     (old.title, old.what, old.why, old.consequences, old.review_on,
      old.concerns_member_id, old.status) then
    insert into public.agreement_versions (agreement_id, family_id, version, snapshot, changed_by)
    values (old.id, old.family_id, old.version,
            jsonb_build_object('title', old.title, 'what', old.what, 'why', old.why,
                               'consequences', old.consequences, 'review_on', old.review_on,
                               'concerns_member_id', old.concerns_member_id, 'status', old.status),
            private.my_member_id());
    new.version := old.version + 1;
  else
    new.version := old.version;
  end if;
  new.updated_by := private.my_member_id();
  return new;
end $$;
create trigger agreement_history before update on public.agreements
  for each row execute function private.agreement_history();

create or replace function private.agreement_log() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.log('accordo_creato', jsonb_build_object('titolo', new.title));
  elsif tg_op = 'UPDATE' then
    perform private.log('accordo_modificato', jsonb_build_object('titolo', new.title, 'versione', new.version));
  else
    perform private.log('accordo_eliminato', jsonb_build_object('titolo', old.title));
  end if;
  return null;
end $$;
create trigger agreement_log after insert or update or delete on public.agreements
  for each row execute function private.agreement_log();

-- Risposta a una proposta: solo genitori, il server timbra chi e quando.
create or replace function private.proposal_response() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (new.agreement_id, new.proposed_by, new.body, new.family_id, new.created_at, new.respond_by)
     is distinct from
     (old.agreement_id, old.proposed_by, old.body, old.family_id, old.created_at, old.respond_by) then
    raise exception 'La proposta non si può riscrivere' using errcode = '42501';
  end if;
  new.responded_by := private.my_member_id();
  new.responded_at := now();
  return new;
end $$;
create trigger proposal_response before update on public.agreement_proposals
  for each row execute function private.proposal_response();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.families            enable row level security;
alter table public.members             enable row level security;
alter table public.invites             enable row level security;
alter table public.agenda_items        enable row level security;
alter table public.paperwork           enable row level security;
alter table public.shopping_items      enable row level security;
alter table public.agreements          enable row level security;
alter table public.agreement_versions  enable row level security;
alter table public.agreement_proposals enable row level security;
alter table public.audit_log           enable row level security;
alter table private.parent_pins        enable row level security;
alter table private.invite_attempts    enable row level security;

-- Niente accesso per utenti non autenticati.
revoke all on all tables in schema public from anon;
revoke all on all tables in schema private from anon, authenticated;

-- families
create policy "famiglia: leggo la mia" on public.families
  for select to authenticated using (id = private.my_family_id());
create policy "famiglia: genitore sbloccato rinomina" on public.families
  for update to authenticated
  using (id = private.my_family_id() and private.is_parent() and private.parent_unlocked())
  with check (id = private.my_family_id());

-- members: tutti i membri si vedono tra loro (nome, colore, ruolo). Scritture solo via funzioni.
create policy "membri: leggo la mia famiglia" on public.members
  for select to authenticated using (family_id = private.my_family_id());
revoke insert, update, delete on public.members from authenticated;

-- invites: solo genitori, in lettura. Creazione e revoca via funzioni.
create policy "inviti: genitori leggono" on public.invites
  for select to authenticated using (family_id = private.my_family_id() and private.is_parent());
revoke insert, update, delete on public.invites from authenticated;
-- L'impronta del codice non si legge mai dal client (privilegio per colonna).
revoke select on public.invites from authenticated;
grant select (id, family_id, role, display_name, created_by, created_at, expires_at, used_at, used_by, revoked_at)
  on public.invites to authenticated;

-- agenda_items
create policy "agenda: leggo" on public.agenda_items
  for select to authenticated using (
    family_id = private.my_family_id()
    and (private.is_parent() or concerns_member_id is null or concerns_member_id = private.my_member_id())
  );
create policy "agenda: inserisco" on public.agenda_items
  for insert to authenticated with check (
    family_id = private.my_family_id()
    and (private.is_parent() or concerns_member_id = private.my_member_id())
  );
create policy "agenda: modifico" on public.agenda_items
  for update to authenticated
  using (
    family_id = private.my_family_id()
    and (private.is_parent() or concerns_member_id = private.my_member_id())
  )
  with check (
    family_id = private.my_family_id()
    and (private.is_parent() or concerns_member_id = private.my_member_id())
  );
create policy "agenda: elimino" on public.agenda_items
  for delete to authenticated using (
    family_id = private.my_family_id()
    and (private.is_parent()
         or (created_by = private.my_member_id() and concerns_member_id = private.my_member_id()))
  );

-- paperwork: i genitori gestiscono, l'adolescente vede solo ciò che lo riguarda.
create policy "pratiche: leggo" on public.paperwork
  for select to authenticated using (
    family_id = private.my_family_id()
    and (private.is_parent() or concerns_member_id = private.my_member_id())
  );
create policy "pratiche: genitori scrivono" on public.paperwork
  for all to authenticated
  using (family_id = private.my_family_id() and private.is_parent())
  with check (family_id = private.my_family_id() and private.is_parent());

-- shopping_items: lista condivisa da tutta la famiglia.
create policy "spesa: tutta la famiglia" on public.shopping_items
  for all to authenticated
  using (family_id = private.my_family_id())
  with check (family_id = private.my_family_id());

-- agreements
create policy "accordi: leggo" on public.agreements
  for select to authenticated using (
    family_id = private.my_family_id()
    and (private.is_parent() or concerns_member_id is null or concerns_member_id = private.my_member_id())
  );
create policy "accordi: genitore sbloccato inserisce" on public.agreements
  for insert to authenticated with check (
    family_id = private.my_family_id() and private.is_parent() and private.parent_unlocked()
  );
create policy "accordi: genitore sbloccato modifica" on public.agreements
  for update to authenticated
  using (family_id = private.my_family_id() and private.is_parent() and private.parent_unlocked())
  with check (family_id = private.my_family_id());
create policy "accordi: genitore sbloccato elimina" on public.agreements
  for delete to authenticated
  using (family_id = private.my_family_id() and private.is_parent() and private.parent_unlocked());

-- agreement_versions: stessa visibilità dell'accordo; scritture solo dal trigger.
create policy "versioni accordi: leggo" on public.agreement_versions
  for select to authenticated using (
    family_id = private.my_family_id()
    and exists (select 1 from public.agreements a where a.id = agreement_id)
  );
revoke insert, update, delete on public.agreement_versions from authenticated;

-- agreement_proposals
create policy "proposte: leggo" on public.agreement_proposals
  for select to authenticated using (
    family_id = private.my_family_id()
    and (private.is_parent() or proposed_by = private.my_member_id())
  );
create policy "proposte: propongo" on public.agreement_proposals
  for insert to authenticated with check (
    family_id = private.my_family_id()
    and proposed_by = private.my_member_id()
    and (agreement_id is null
         or exists (select 1 from public.agreements a where a.id = agreement_id))
  );
create policy "proposte: genitori rispondono" on public.agreement_proposals
  for update to authenticated
  using (family_id = private.my_family_id() and private.is_parent())
  with check (family_id = private.my_family_id() and private.is_parent());
revoke delete on public.agreement_proposals from authenticated;

-- audit_log: lo leggono i genitori, nessuno lo scrive o cancella dal client.
create policy "registro: genitori leggono" on public.audit_log
  for select to authenticated using (family_id = private.my_family_id() and private.is_parent());
revoke insert, update, delete on public.audit_log from authenticated;

-- ---------------------------------------------------------------------------
-- Funzioni chiamabili dall'app (RPC)
-- ---------------------------------------------------------------------------

create or replace function public.create_family(
  p_family_name text, p_display_name text, p_pin text, p_color text default '#ec4899'
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_family uuid; v_member uuid;
begin
  if auth.uid() is null then raise exception 'Accesso richiesto' using errcode = '42501'; end if;
  if exists (select 1 from public.members where user_id = auth.uid()) then
    raise exception 'Fai già parte di una famiglia' using errcode = 'P0001';
  end if;
  if p_pin !~ '^[0-9]{4,6}$' then
    raise exception 'Il PIN deve avere da 4 a 6 cifre' using errcode = 'P0001';
  end if;
  insert into public.families (name) values (btrim(p_family_name)) returning id into v_family;
  insert into public.members (family_id, user_id, display_name, role, color, is_admin)
    values (v_family, auth.uid(), btrim(p_display_name), 'parent', p_color, true)
    returning id into v_member;
  insert into private.parent_pins (member_id, pin_hash)
    values (v_member, extensions.crypt(p_pin, extensions.gen_salt('bf', 8)));
  perform private.log('famiglia_creata', jsonb_build_object('nome', btrim(p_family_name)));
  return v_family;
end $$;

-- PIN: 5 tentativi sbagliati bloccano per 15 minuti. Se giusto, sblocca per 10 minuti.
create or replace function public.unlock_parent_area(p_pin text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_member uuid; v_row private.parent_pins;
begin
  select id into v_member from public.members where user_id = auth.uid() and role = 'parent';
  if v_member is null then raise exception 'Solo per i genitori' using errcode = '42501'; end if;
  select * into v_row from private.parent_pins where member_id = v_member for update;
  if not found then raise exception 'PIN non ancora impostato' using errcode = 'P0001'; end if;
  if v_row.locked_until is not null and v_row.locked_until > now() then
    raise exception 'Troppi tentativi. Riprova tra qualche minuto' using errcode = 'P0001';
  end if;
  if v_row.pin_hash = extensions.crypt(coalesce(p_pin, ''), v_row.pin_hash) then
    update private.parent_pins
       set failed_attempts = 0, locked_until = null, unlocked_until = now() + interval '10 minutes'
     where member_id = v_member;
    return true;
  end if;
  update private.parent_pins
     set failed_attempts = case when failed_attempts + 1 >= 5 then 0 else failed_attempts + 1 end,
         locked_until    = case when failed_attempts + 1 >= 5 then now() + interval '15 minutes' else null end
   where member_id = v_member;
  if v_row.failed_attempts + 1 >= 5 then
    perform private.log('pin_bloccato');
  end if;
  return false;
end $$;

create or replace function public.lock_parent_area() returns void
language sql security definer set search_path = '' as $$
  update private.parent_pins set unlocked_until = null
   where member_id = (select id from public.members where user_id = auth.uid())
$$;

create or replace function public.parent_area_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'has_pin', p.member_id is not null,
    'unlocked', coalesce(p.unlocked_until > now(), false),
    'unlocked_until', p.unlocked_until)
  from public.members m
  left join private.parent_pins p on p.member_id = m.id
  where m.user_id = auth.uid() and m.role = 'parent'
$$;

-- Imposta o cambia il PIN. Se esiste già serve quello vecchio.
-- Restituisce false se il PIN attuale è sbagliato (senza annullare il conteggio dei tentativi).
create or replace function public.set_parent_pin(p_new_pin text, p_old_pin text default null)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_member uuid; v_hash text;
begin
  select id into v_member from public.members where user_id = auth.uid() and role = 'parent';
  if v_member is null then raise exception 'Solo per i genitori' using errcode = '42501'; end if;
  if p_new_pin !~ '^[0-9]{4,6}$' then
    raise exception 'Il PIN deve avere da 4 a 6 cifre' using errcode = 'P0001';
  end if;
  select pin_hash into v_hash from private.parent_pins where member_id = v_member;
  if v_hash is not null then
    if not public.unlock_parent_area(p_old_pin) then
      return false;
    end if;
    update private.parent_pins
       set pin_hash = extensions.crypt(p_new_pin, extensions.gen_salt('bf', 8))
     where member_id = v_member;
    perform private.log('pin_cambiato');
  else
    insert into private.parent_pins (member_id, pin_hash)
      values (v_member, extensions.crypt(p_new_pin, extensions.gen_salt('bf', 8)));
    perform private.log('pin_impostato');
  end if;
  return true;
end $$;

-- Crea un invito monouso. Restituisce il codice in chiaro una sola volta.
create or replace function public.create_invite(
  p_role text, p_display_name text, p_hours int default 72
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_member uuid; v_family uuid; v_code text; v_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea; v_id uuid; v_expires timestamptz; i int;
begin
  select id, family_id into v_member, v_family
    from public.members where user_id = auth.uid() and role = 'parent';
  if v_member is null then raise exception 'Solo i genitori possono invitare' using errcode = '42501'; end if;
  if not private.parent_unlocked() then raise exception 'Inserisci il PIN genitori' using errcode = '42501'; end if;
  if p_role not in ('parent', 'teen') then raise exception 'Ruolo non valido' using errcode = 'P0001'; end if;
  if p_hours is null or p_hours < 1 or p_hours > 168 then
    raise exception 'Durata invito tra 1 ora e 7 giorni' using errcode = 'P0001';
  end if;
  if (select count(*) from public.invites
       where family_id = v_family and used_at is null and revoked_at is null and expires_at > now()) >= 10 then
    raise exception 'Troppi inviti aperti: revocane qualcuno' using errcode = 'P0001';
  end if;
  if (select count(*) from public.invites
       where family_id = v_family and created_at > now() - interval '1 day') >= 20 then
    raise exception 'Hai creato troppi inviti oggi' using errcode = 'P0001';
  end if;

  v_bytes := extensions.gen_random_bytes(10);
  v_code := '';
  for i in 0..9 loop
    v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
  end loop;
  v_expires := now() + make_interval(hours => p_hours);

  insert into public.invites (family_id, code_hash, role, display_name, created_by, expires_at)
  values (v_family, encode(extensions.digest(v_code, 'sha256'), 'hex'), p_role,
          btrim(p_display_name), v_member, v_expires)
  returning id into v_id;

  perform private.log('invito_creato', jsonb_build_object('per', btrim(p_display_name), 'ruolo', p_role));
  return jsonb_build_object('id', v_id, 'code', v_code, 'expires_at', v_expires);
end $$;

create or replace function public.revoke_invite(p_invite_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  if not (private.is_parent() and private.parent_unlocked()) then
    raise exception 'Inserisci il PIN genitori' using errcode = '42501';
  end if;
  update public.invites set revoked_at = now()
   where id = p_invite_id and family_id = private.my_family_id() and used_at is null and revoked_at is null
  returning display_name into v_name;
  if v_name is null then raise exception 'Invito non trovato' using errcode = 'P0001'; end if;
  perform private.log('invito_revocato', jsonb_build_object('per', v_name));
end $$;

-- Entrare in famiglia con un codice. Gli adolescenti devono avere almeno 14 anni.
create or replace function public.accept_invite(
  p_code text, p_display_name text default null, p_birth_year int default null,
  p_confirm_14 boolean default false, p_color text default '#f97316'
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_inv public.invites; v_member uuid; v_code text; v_year int := extract(year from now())::int;
begin
  if auth.uid() is null then raise exception 'Accesso richiesto' using errcode = '42501'; end if;
  if exists (select 1 from public.members where user_id = auth.uid()) then
    raise exception 'Fai già parte di una famiglia' using errcode = 'P0001';
  end if;
  if (select count(*) from private.invite_attempts
       where user_id = auth.uid() and at > now() - interval '1 hour') >= 10 then
    raise exception 'Troppi tentativi. Riprova tra un''ora' using errcode = 'P0001';
  end if;

  v_code := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  select * into v_inv from public.invites
   where code_hash = encode(extensions.digest(v_code, 'sha256'), 'hex')
   for update;

  if not found or v_inv.used_at is not null or v_inv.revoked_at is not null or v_inv.expires_at <= now() then
    insert into private.invite_attempts (user_id) values (auth.uid());
    raise exception 'Codice non valido o scaduto' using errcode = 'P0001';
  end if;

  if v_inv.role = 'teen' then
    if p_birth_year is null or not coalesce(p_confirm_14, false) or v_year - p_birth_year < 14 then
      raise exception 'Per entrare servono almeno 14 anni compiuti' using errcode = 'P0001';
    end if;
    if v_year - p_birth_year > 19 then
      raise exception 'Anno di nascita non valido per un adolescente' using errcode = 'P0001';
    end if;
  end if;

  insert into public.members (family_id, user_id, display_name, role, birth_year, color)
  values (v_inv.family_id, auth.uid(),
          coalesce(nullif(btrim(p_display_name), ''), v_inv.display_name),
          v_inv.role, case when v_inv.role = 'teen' then p_birth_year end, p_color)
  returning id into v_member;

  update public.invites set used_at = now(), used_by = v_member where id = v_inv.id;
  perform private.log('invito_accettato',
    jsonb_build_object('nome', coalesce(nullif(btrim(p_display_name), ''), v_inv.display_name),
                       'ruolo', v_inv.role, 'invitato_da', v_inv.created_by));
  return v_inv.family_id;
end $$;

-- Modifica nome e colore: il proprio profilo, oppure quello di chiunque se genitore.
create or replace function public.update_member(
  p_member_id uuid, p_display_name text default null, p_color text default null
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.members
                  where id = p_member_id and family_id = private.my_family_id()) then
    raise exception 'Membro non trovato' using errcode = '42501';
  end if;
  if p_member_id <> private.my_member_id() and not private.is_parent() then
    raise exception 'Puoi modificare solo il tuo profilo' using errcode = '42501';
  end if;
  update public.members
     set display_name = coalesce(nullif(btrim(p_display_name), ''), display_name),
         color = coalesce(p_color, color)
   where id = p_member_id;
end $$;

-- Rimuovere un membro: genitore con PIN, non sé stesso, non chi ha creato la famiglia.
create or replace function public.remove_member(p_member_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_target public.members;
begin
  if not (private.is_parent() and private.parent_unlocked()) then
    raise exception 'Inserisci il PIN genitori' using errcode = '42501';
  end if;
  select * into v_target from public.members
   where id = p_member_id and family_id = private.my_family_id();
  if not found then raise exception 'Membro non trovato' using errcode = 'P0001'; end if;
  if v_target.user_id = auth.uid() then
    raise exception 'Non puoi rimuovere te stesso da qui' using errcode = 'P0001';
  end if;
  if v_target.is_admin then
    raise exception 'Chi ha creato la famiglia non si può rimuovere da qui' using errcode = 'P0001';
  end if;
  perform private.log('membro_rimosso', jsonb_build_object('nome', v_target.display_name, 'ruolo', v_target.role));
  delete from public.members where id = p_member_id;
end $$;

revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.create_family(text, text, text, text),
  public.unlock_parent_area(text),
  public.lock_parent_area(),
  public.parent_area_status(),
  public.set_parent_pin(text, text),
  public.create_invite(text, text, int),
  public.revoke_invite(uuid),
  public.accept_invite(text, text, int, boolean, text),
  public.update_member(uuid, text, text),
  public.remove_member(uuid)
to authenticated;

-- ---------------------------------------------------------------------------
-- Tempo reale (Supabase Realtime rispetta la RLS)
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table
      public.agenda_items, public.paperwork, public.shopping_items,
      public.agreements, public.agreement_proposals, public.members;
  end if;
end $$;
