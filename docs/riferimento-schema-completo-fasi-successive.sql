-- Casa mia, regole nostre — schema Supabase (contratto database, versione 1)
-- Da eseguire UNA volta in Supabase > SQL Editor, prima di collegare l'app.
-- Regole di base:
--   * un utente appartiene a una sola famiglia (semplifica e protegge la versione 1)
--   * ogni tabella con dati di famiglia ha family_id e Row Level Security attiva
--   * famiglie e membri si creano SOLO dalle funzioni create_family / redeem_invite
--   * i codici invito sono monouso, scadono in 7 giorni e nel database
--     viene salvata solo la loro impronta (hash), mai il codice in chiaro
--   * niente geolocalizzazione, niente voti, niente chat: dati minimi

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- famiglie
create table public.families (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);

create table public.family_members (
  family_id uuid not null references public.families (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 60),
  role text not null check (role in ('genitore', 'adolescente')),
  is_admin boolean not null default false,
  color text not null default '#f59e0b' check (char_length(color) <= 20),
  birth_year int check (birth_year between 1920 and 2100),
  joined_at timestamptz not null default now(),
  primary key (family_id, user_id),
  unique (user_id)
);

create table public.family_invites (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  code_hash text not null unique,
  role text not null check (role in ('genitore', 'adolescente')),
  created_by uuid not null references auth.users (id),
  expires_at timestamptz not null default (now() + interval '7 days'),
  used_at timestamptz,
  used_by uuid references auth.users (id),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

-- ------------------------------------------------------------- funzioni base
-- security definer: leggono family_members senza innescare le policy (niente ricorsione)
create or replace function public.current_family_id()
returns uuid language sql stable security definer set search_path = public as $$
  select family_id from public.family_members where user_id = auth.uid()
$$;

create or replace function public.is_parent()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.family_members
    where user_id = auth.uid() and role = 'genitore'
  )
$$;

-- Il primo genitore crea la famiglia e diventa amministratore.
create or replace function public.create_family(p_name text, p_display_name text, p_color text default '#f59e0b')
returns uuid language plpgsql security definer set search_path = public as $$
declare v_family uuid;
begin
  if auth.uid() is null then raise exception 'Non autenticato'; end if;
  if exists (select 1 from public.family_members where user_id = auth.uid()) then
    raise exception 'Questo utente appartiene gia a una famiglia';
  end if;
  insert into public.families (name, created_by) values (p_name, auth.uid())
  returning id into v_family;
  insert into public.family_members (family_id, user_id, display_name, role, is_admin, color)
  values (v_family, auth.uid(), p_display_name, 'genitore', true, p_color);
  return v_family;
end $$;

-- Un genitore crea un invito: il codice in chiaro viene restituito una sola volta.
create or replace function public.create_invite(p_role text)
returns text language plpgsql security definer set search_path = public as $$
declare v_code text; v_family uuid;
begin
  v_family := public.current_family_id();
  if v_family is null or not public.is_parent() then
    raise exception 'Solo un genitore puo invitare';
  end if;
  if p_role not in ('genitore', 'adolescente') then raise exception 'Ruolo non valido'; end if;
  v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16));
  insert into public.family_invites (family_id, code_hash, role, created_by)
  values (v_family, encode(sha256(v_code::bytea), 'hex'), p_role, auth.uid());
  return v_code;
end $$;

-- Chi riceve l'invito entra nella famiglia. I minorenni entrano solo cosi.
create or replace function public.redeem_invite(p_code text, p_display_name text, p_color text default '#8b5cf6')
returns uuid language plpgsql security definer set search_path = public as $$
declare v_invite public.family_invites%rowtype;
begin
  if auth.uid() is null then raise exception 'Non autenticato'; end if;
  if exists (select 1 from public.family_members where user_id = auth.uid()) then
    raise exception 'Questo utente appartiene gia a una famiglia';
  end if;
  select * into v_invite from public.family_invites
  where code_hash = encode(sha256(upper(trim(p_code))::bytea), 'hex')
    and used_at is null and revoked_at is null and expires_at > now()
  for update;
  if not found then raise exception 'Invito non valido o scaduto'; end if;
  insert into public.family_members (family_id, user_id, display_name, role, color)
  values (v_invite.family_id, auth.uid(), p_display_name, v_invite.role, p_color);
  perform set_config('app.redeeming_invite', '1', true);
  update public.family_invites set used_at = now(), used_by = auth.uid() where id = v_invite.id;
  return v_invite.family_id;
end $$;

-- ------------------------------------------------------------ dati di famiglia
create table public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  starts_at timestamptz not null,
  ends_at timestamptz,
  category text not null default 'famiglia' check (char_length(category) <= 40),
  member_user_id uuid references auth.users (id),      -- chi riguarda; null = tutta la famiglia
  parent_action text not null default 'nessuna'
    check (parent_action in ('nessuna', 'firmare', 'pagare', 'accompagnare')),
  notes text check (char_length(notes) <= 1000),
  done_at timestamptz,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);

create table public.responsibilities (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  icon text not null default 'casa' check (char_length(icon) <= 40),
  active boolean not null default true,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);

create table public.responsibility_turns (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  responsibility_id uuid not null references public.responsibilities (id) on delete cascade,
  member_user_id uuid not null references auth.users (id),
  due_date date not null,
  done_at timestamptz,
  confirmed_by uuid references auth.users (id),
  confirmed_at timestamptz,
  unique (responsibility_id, due_date)
);

create table public.menu_entries (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  week_start date not null,                            -- lunedi della settimana
  day_of_week int not null check (day_of_week between 1 and 7),
  dish text not null check (char_length(dish) between 1 and 160),
  proposed_by uuid not null references auth.users (id),
  notes text check (char_length(notes) <= 500),
  unique (family_id, week_start, day_of_week)
);

-- Il cuore dice "mi piace": non elimina nessun piatto, serve a riproporre i preferiti.
create table public.menu_likes (
  family_id uuid not null references public.families (id) on delete cascade,
  menu_entry_id uuid not null references public.menu_entries (id) on delete cascade,
  user_id uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  primary key (menu_entry_id, user_id)
);

create table public.shopping_items (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  category text not null default 'altro' check (char_length(category) <= 40),
  quantity text check (char_length(quantity) <= 60),
  checked boolean not null default false,
  checked_by uuid references auth.users (id),
  added_by uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);

create table public.theme_nights (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  night_date date not null,
  organizer_user_id uuid not null references auth.users (id),
  theme text not null check (char_length(theme) between 1 and 160),
  menu text check (char_length(menu) <= 1000),
  budget_cents int check (budget_cents >= 0),
  playlist text check (char_length(playlist) <= 300),
  film_or_game text check (char_length(film_or_game) <= 300),
  guests text check (char_length(guests) <= 300),
  rating int check (rating between 1 and 5),
  notes text check (char_length(notes) <= 1000),
  created_at timestamptz not null default now()
);

-- Riordino lampo: classifica separata per compito, tempo valido solo
-- dopo la conferma di un genitore (mamma o papa, indifferentemente).
create table public.speed_challenges (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  active boolean not null default true,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);

create table public.speed_runs (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  challenge_id uuid not null references public.speed_challenges (id) on delete cascade,
  member_user_id uuid not null references auth.users (id),
  seconds int not null check (seconds between 1 and 7200),
  status text not null default 'in_attesa' check (status in ('in_attesa', 'confermato', 'respinto')),
  confirmed_by uuid references auth.users (id),
  confirmed_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.money_entries (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  member_user_id uuid not null references auth.users (id),
  kind text not null check (kind in ('paghetta', 'obiettivo_risparmio', 'lavoro_extra', 'rimborso')),
  title text not null check (char_length(title) between 1 and 160),
  amount_cents int not null,
  target_cents int check (target_cents >= 0),
  due_date date,
  done_at timestamptz,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);

create table public.agreements (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  member_user_id uuid references auth.users (id),      -- null = vale per tutti
  title text not null check (char_length(title) between 1 and 160),
  what text not null check (char_length(what) <= 1000),
  why text check (char_length(why) <= 1000),
  consequence text check (char_length(consequence) <= 1000),
  review_date date,
  version int not null default 1,
  active boolean not null default true,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);

create table public.agreement_requests (              -- pulsante "Parliamone"
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  agreement_id uuid references public.agreements (id) on delete set null,
  requested_by uuid not null references auth.users (id),
  message text not null check (char_length(message) between 1 and 1000),
  status text not null default 'aperta' check (status in ('aperta', 'risposta', 'chiusa')),
  response text check (char_length(response) <= 1000),
  responded_by uuid references auth.users (id),
  responded_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  actor_user_id uuid not null references auth.users (id),
  action text not null check (char_length(action) <= 80),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index on public.calendar_events (family_id, starts_at);
create index on public.responsibility_turns (family_id, due_date);
create index on public.menu_entries (family_id, week_start);
create index on public.shopping_items (family_id, checked);
create index on public.speed_runs (family_id, challenge_id, status, seconds);
create index on public.money_entries (family_id, member_user_id);
create index on public.agreement_requests (family_id, status);

-- ------------------------------------------------------------------- policy
alter table public.families enable row level security;
alter table public.family_members enable row level security;
alter table public.family_invites enable row level security;
alter table public.calendar_events enable row level security;
alter table public.responsibilities enable row level security;
alter table public.responsibility_turns enable row level security;
alter table public.menu_entries enable row level security;
alter table public.menu_likes enable row level security;
alter table public.shopping_items enable row level security;
alter table public.theme_nights enable row level security;
alter table public.speed_challenges enable row level security;
alter table public.speed_runs enable row level security;
alter table public.money_entries enable row level security;
alter table public.agreements enable row level security;
alter table public.agreement_requests enable row level security;
alter table public.audit_log enable row level security;

-- Famiglia e membri: si vedono solo i propri. Creazione solo dalle funzioni sopra.
create policy families_select on public.families for select to authenticated
  using (id = public.current_family_id());
create policy families_update on public.families for update to authenticated
  using (id = public.current_family_id() and public.is_parent())
  with check (id = public.current_family_id() and public.is_parent());

create policy members_select on public.family_members for select to authenticated
  using (family_id = public.current_family_id());
create policy members_update on public.family_members for update to authenticated
  using (family_id = public.current_family_id() and (user_id = auth.uid() or public.is_parent()))
  with check (family_id = public.current_family_id());
create policy members_delete on public.family_members for delete to authenticated
  using (family_id = public.current_family_id() and public.is_parent()
         and user_id <> auth.uid() and not is_admin);

-- Inviti: li vedono e li revocano solo i genitori; creazione solo da create_invite.
create policy invites_select on public.family_invites for select to authenticated
  using (family_id = public.current_family_id() and public.is_parent());
create policy invites_update on public.family_invites for update to authenticated
  using (family_id = public.current_family_id() and public.is_parent())
  with check (family_id = public.current_family_id() and public.is_parent());

-- Calendario: ognuno inserisce a proprio nome; modifica o cancella
-- solo chi l'ha inserito o un genitore. Niente inserimenti nascosti per altri.
create policy calendar_select on public.calendar_events for select to authenticated
  using (family_id = public.current_family_id());
create policy calendar_insert on public.calendar_events for insert to authenticated
  with check (family_id = public.current_family_id() and created_by = auth.uid());
create policy calendar_update on public.calendar_events for update to authenticated
  using (family_id = public.current_family_id() and (created_by = auth.uid() or public.is_parent()))
  with check (family_id = public.current_family_id());
create policy calendar_delete on public.calendar_events for delete to authenticated
  using (family_id = public.current_family_id() and (created_by = auth.uid() or public.is_parent()));

-- Responsabilita e compiti del Riordino lampo: li definiscono i genitori.
create policy responsibilities_select on public.responsibilities for select to authenticated
  using (family_id = public.current_family_id());
create policy responsibilities_write on public.responsibilities for all to authenticated
  using (family_id = public.current_family_id() and public.is_parent())
  with check (family_id = public.current_family_id() and public.is_parent());
create policy speed_challenges_select on public.speed_challenges for select to authenticated
  using (family_id = public.current_family_id());
create policy speed_challenges_write on public.speed_challenges for all to authenticated
  using (family_id = public.current_family_id() and public.is_parent())
  with check (family_id = public.current_family_id() and public.is_parent());

-- Turni: li assegnano i genitori; il ragazzo segna fatto il proprio
-- (la conferma resta ai genitori, vedi trigger qui sotto).
create policy turns_select on public.responsibility_turns for select to authenticated
  using (family_id = public.current_family_id());
create policy turns_insert on public.responsibility_turns for insert to authenticated
  with check (family_id = public.current_family_id() and public.is_parent());
create policy turns_update on public.responsibility_turns for update to authenticated
  using (family_id = public.current_family_id()
         and (public.is_parent() or member_user_id = auth.uid()))
  with check (family_id = public.current_family_id()
              and (public.is_parent() or member_user_id = auth.uid()));
create policy turns_delete on public.responsibility_turns for delete to authenticated
  using (family_id = public.current_family_id() and public.is_parent());

-- Menu: propone chi tocca a turno, a proprio nome; corregge chi ha proposto o un genitore.
create policy menu_select on public.menu_entries for select to authenticated
  using (family_id = public.current_family_id());
create policy menu_insert on public.menu_entries for insert to authenticated
  with check (family_id = public.current_family_id() and proposed_by = auth.uid());
create policy menu_update on public.menu_entries for update to authenticated
  using (family_id = public.current_family_id() and (proposed_by = auth.uid() or public.is_parent()))
  with check (family_id = public.current_family_id());
create policy menu_delete on public.menu_entries for delete to authenticated
  using (family_id = public.current_family_id() and (proposed_by = auth.uid() or public.is_parent()));

-- Spesa: tutti aggiungono e spuntano; cancella chi ha aggiunto o un genitore.
create policy shopping_select on public.shopping_items for select to authenticated
  using (family_id = public.current_family_id());
create policy shopping_insert on public.shopping_items for insert to authenticated
  with check (family_id = public.current_family_id() and added_by = auth.uid());
create policy shopping_update on public.shopping_items for update to authenticated
  using (family_id = public.current_family_id())
  with check (family_id = public.current_family_id());
create policy shopping_delete on public.shopping_items for delete to authenticated
  using (family_id = public.current_family_id() and (added_by = auth.uid() or public.is_parent()));

-- Serata a tema: la organizza chi tocca, a proprio nome.
create policy theme_select on public.theme_nights for select to authenticated
  using (family_id = public.current_family_id());
create policy theme_insert on public.theme_nights for insert to authenticated
  with check (family_id = public.current_family_id() and organizer_user_id = auth.uid());
create policy theme_update on public.theme_nights for update to authenticated
  using (family_id = public.current_family_id() and (organizer_user_id = auth.uid() or public.is_parent()))
  with check (family_id = public.current_family_id());
create policy theme_delete on public.theme_nights for delete to authenticated
  using (family_id = public.current_family_id() and (organizer_user_id = auth.uid() or public.is_parent()));

-- Accordi: li scrivono i genitori insieme ai ragazzi, ma nel database
-- li salva un genitore. I ragazzi chiedono la revisione con Parliamone.
create policy agreements_select on public.agreements for select to authenticated
  using (family_id = public.current_family_id());
create policy agreements_write on public.agreements for all to authenticated
  using (family_id = public.current_family_id() and public.is_parent())
  with check (family_id = public.current_family_id() and public.is_parent());

create policy requests_select on public.agreement_requests for select to authenticated
  using (family_id = public.current_family_id());
create policy requests_insert on public.agreement_requests for insert to authenticated
  with check (family_id = public.current_family_id() and requested_by = auth.uid());
create policy requests_update on public.agreement_requests for update to authenticated
  using (family_id = public.current_family_id()
         and (public.is_parent() or requested_by = auth.uid()))
  with check (family_id = public.current_family_id());
create policy requests_delete on public.agreement_requests for delete to authenticated
  using (family_id = public.current_family_id() and public.is_parent());

-- Trigger di protezione: le policy decidono CHI puo toccare una riga,
-- questi decidono COSA puo cambiare. Senza, un adolescente potrebbe
-- promuoversi genitore modificando la propria riga in family_members.
create or replace function public.guard_member_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.role, new.is_admin, new.family_id, new.user_id)
     is distinct from (old.role, old.is_admin, old.family_id, old.user_id)
     and not public.is_parent() then
    raise exception 'Ruolo e famiglia li cambia solo un genitore';
  end if;
  return new;
end $$;
create trigger guard_member_update before update on public.family_members
  for each row execute function public.guard_member_update();

create or replace function public.guard_turn_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.confirmed_by, new.confirmed_at, new.member_user_id, new.due_date, new.responsibility_id)
     is distinct from (old.confirmed_by, old.confirmed_at, old.member_user_id, old.due_date, old.responsibility_id)
     and not public.is_parent() then
    raise exception 'Assegnazione e conferma spettano a un genitore';
  end if;
  return new;
end $$;
create trigger guard_turn_update before update on public.responsibility_turns
  for each row execute function public.guard_turn_update();

create or replace function public.guard_money_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.amount_cents, new.target_cents, new.kind, new.member_user_id)
     is distinct from (old.amount_cents, old.target_cents, old.kind, old.member_user_id)
     and not public.is_parent() then
    raise exception 'Importi e paghetta li cambia solo un genitore';
  end if;
  return new;
end $$;
create trigger guard_money_update before update on public.money_entries
  for each row execute function public.guard_money_update();

create or replace function public.guard_request_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.response, new.responded_by, new.responded_at)
     is distinct from (old.response, old.responded_by, old.responded_at)
     and not public.is_parent() then
    raise exception 'Alla richiesta risponde un genitore';
  end if;
  return new;
end $$;
create trigger guard_request_update before update on public.agreement_requests
  for each row execute function public.guard_request_update();

create or replace function public.guard_invite_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Dall'app un invito si puo solo revocare; il resto lo fa redeem_invite.
  if (new.code_hash, new.role, new.family_id, new.used_at, new.used_by, new.expires_at)
     is distinct from (old.code_hash, old.role, old.family_id, old.used_at, old.used_by, old.expires_at)
     and coalesce(current_setting('app.redeeming_invite', true), '') <> '1' then
    raise exception 'Un invito si puo solo revocare';
  end if;
  return new;
end $$;
create trigger guard_invite_update before update on public.family_invites
  for each row execute function public.guard_invite_update();

-- Cuori sul menu: ognuno mette e toglie solo il proprio.
create policy menu_likes_select on public.menu_likes for select to authenticated
  using (family_id = public.current_family_id());
create policy menu_likes_insert on public.menu_likes for insert to authenticated
  with check (family_id = public.current_family_id() and user_id = auth.uid());
create policy menu_likes_delete on public.menu_likes for delete to authenticated
  using (family_id = public.current_family_id() and user_id = auth.uid());

-- Riordino lampo: il ragazzo registra il proprio tempo in attesa;
-- solo un genitore puo confermarlo o respingerlo.
create policy speed_runs_select on public.speed_runs for select to authenticated
  using (family_id = public.current_family_id());
create policy speed_runs_insert on public.speed_runs for insert to authenticated
  with check (family_id = public.current_family_id()
              and member_user_id = auth.uid() and status = 'in_attesa');
create policy speed_runs_confirm on public.speed_runs for update to authenticated
  using (family_id = public.current_family_id() and public.is_parent())
  with check (family_id = public.current_family_id() and public.is_parent());

-- Soldi: i genitori vedono tutto, l'adolescente solo i propri.
-- Scrivono i genitori; l'adolescente puo segnare come fatto un suo obiettivo.
create policy money_select on public.money_entries for select to authenticated
  using (family_id = public.current_family_id()
         and (public.is_parent() or member_user_id = auth.uid()));
create policy money_insert on public.money_entries for insert to authenticated
  with check (family_id = public.current_family_id() and public.is_parent());
create policy money_update on public.money_entries for update to authenticated
  using (family_id = public.current_family_id()
         and (public.is_parent() or member_user_id = auth.uid()))
  with check (family_id = public.current_family_id()
              and (public.is_parent() or member_user_id = auth.uid()));
create policy money_delete on public.money_entries for delete to authenticated
  using (family_id = public.current_family_id() and public.is_parent());

-- Registro attivita sensibili: lo leggono solo i genitori, lo scrive l'app.
create policy audit_select on public.audit_log for select to authenticated
  using (family_id = public.current_family_id() and public.is_parent());
create policy audit_insert on public.audit_log for insert to authenticated
  with check (family_id = public.current_family_id() and actor_user_id = auth.uid());

-- Le funzioni si possono chiamare solo da utenti autenticati.
revoke all on function public.create_family(text, text, text) from public, anon;
revoke all on function public.create_invite(text) from public, anon;
revoke all on function public.redeem_invite(text, text, text) from public, anon;
grant execute on function public.create_family(text, text, text) to authenticated;
grant execute on function public.create_invite(text) to authenticated;
grant execute on function public.redeem_invite(text, text, text) to authenticated;

-- Controllo finale: deve restituire 16 tabelle, tutte con rowsecurity = true.
-- select tablename, rowsecurity from pg_tables where schemaname = 'public' order by tablename;
