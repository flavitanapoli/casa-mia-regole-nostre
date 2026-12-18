-- Casa mia, regole nostre — Fase 2
-- Scuola: verifiche, piano di studio, materiale da portare (niente voti, per scelta).
-- Casa: responsabilità a rotazione, menu della settimana con "mi piace",
--       serata a tema con archivio e voti.
--
-- Stessi principi della fase 1: family_id e autore timbrati dal server,
-- riferimenti ai membri solo dentro la stessa famiglia, RLS su tutto.

-- ---------------------------------------------------------------------------
-- Correzione fase 1: il limite anti-abuso guardava created_by prima che il server
-- lo timbrasse (i trigger partono in ordine alfabetico: rate_limit < stamp_owner),
-- quindi non contava nulla. Ora usa direttamente chi sta scrivendo.
-- ---------------------------------------------------------------------------
create or replace function private.rate_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  execute format(
    'select count(*) from %I.%I where created_by = $1 and created_at > now() - interval ''1 minute''',
    tg_table_schema, tg_table_name)
  into n using private.my_member_id();
  if n >= 60 then
    raise exception 'Troppi inserimenti in poco tempo, riprova tra un minuto' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- Correzione fase 1: togliere dalla famiglia qualcuno che aveva scritto qualcosa
-- falliva, perché il database azzera created_by e il blocco lo impediva.
-- Ora l'azzeramento è permesso solo se quel membro non esiste più.
create or replace function private.freeze_ownership() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.family_id is distinct from old.family_id then
    raise exception 'family_id non modificabile' using errcode = '42501';
  end if;
  if new.created_by is distinct from old.created_by
     and not (new.created_by is null
              and not exists (select 1 from public.members m where m.id = old.created_by)) then
    raise exception 'created_by non modificabile' using errcode = '42501';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Scuola: nuove voci in agenda
-- ---------------------------------------------------------------------------

alter table public.agenda_items drop constraint agenda_items_kind_check;
alter table public.agenda_items add constraint agenda_items_kind_check
  check (kind in ('impegno', 'scadenza', 'verifica', 'altro', 'materiale', 'studio'));
alter table public.agenda_items add column subject text
  check (subject is null or char_length(btrim(subject)) between 1 and 60);

-- L'adolescente può solo spuntare ciò che non ha scritto lui: ora vale anche per la materia.
create or replace function private.teen_agenda_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.is_parent() then return new; end if;
  if new.created_by is distinct from private.my_member_id() then
    if (new.title, new.notes, new.kind, new.day, new.at_time,
        new.concerns_member_id, new.driver_member_id, new.subject)
       is distinct from
       (old.title, old.notes, old.kind, old.day, old.at_time,
        old.concerns_member_id, old.driver_member_id, old.subject) then
      raise exception 'Puoi solo segnarlo come fatto' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Casa: responsabilità a rotazione
-- ---------------------------------------------------------------------------

create table public.responsibilities (
  id              uuid primary key default gen_random_uuid(),
  family_id       uuid not null references public.families(id) on delete cascade,
  title           text not null check (char_length(btrim(title)) between 1 and 60),
  icon            text not null default 'casa' check (icon ~ '^[a-z_]{1,30}$'),
  frequency       text not null default 'settimanale' check (frequency in ('giornaliera', 'settimanale')),
  rotation        uuid[] not null default '{}' check (cardinality(rotation) <= 12),
  rotation_start  date not null default current_date,
  active          boolean not null default true,
  created_by      uuid references public.members(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index on public.responsibilities (family_id);

create table public.responsibility_done (
  id                 uuid primary key default gen_random_uuid(),
  family_id          uuid not null references public.families(id) on delete cascade,
  responsibility_id  uuid not null references public.responsibilities(id) on delete cascade,
  period_start       date not null,
  member_id          uuid,          -- di chi era il turno (calcolato dal server)
  done_by            uuid references public.members(id) on delete set null,
  done_at            timestamptz not null default now(),
  unique (responsibility_id, period_start),
  foreign key (family_id, member_id)
    references public.members(family_id, id) on delete set null (member_id)
);
create index on public.responsibility_done (family_id, period_start);

-- Inizio del periodo che contiene p_day (giorno, oppure lunedì della settimana).
create or replace function private.period_start(p_frequency text, p_day date) returns date
language sql immutable set search_path = '' as $$
  select case when p_frequency = 'giornaliera' then p_day
              else p_day - (extract(isodow from p_day)::int - 1) end
$$;

-- Di chi è il turno in un certo giorno. La stessa regola è usata dall'app.
create or replace function private.assignee(p_responsibility uuid, p_day date) returns uuid
language sql stable security definer set search_path = '' as $$
  select case when cardinality(r.rotation) = 0 then null else
    r.rotation[1 + (
      (case when r.frequency = 'giornaliera'
            then p_day - r.rotation_start
            else (private.period_start('settimanale', p_day)
                  - private.period_start('settimanale', r.rotation_start)) / 7 end)
      % cardinality(r.rotation) + cardinality(r.rotation)) % cardinality(r.rotation)]
  end
  from public.responsibilities r where r.id = p_responsibility
$$;

-- La rotazione può contenere solo membri della stessa famiglia, senza doppioni.
create or replace function private.check_rotation() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(distinct x) from unnest(new.rotation) x) <> cardinality(new.rotation) then
    raise exception 'Una persona compare due volte nella rotazione' using errcode = 'P0001';
  end if;
  if exists (select 1 from unnest(new.rotation) x
             where not exists (select 1 from public.members m
                               where m.id = x and m.family_id = new.family_id)) then
    raise exception 'Nella rotazione c''è qualcuno che non è della famiglia' using errcode = '42501';
  end if;
  return new;
end $$;

-- Segnare fatto: il server decide famiglia, periodo, di chi era il turno e chi l'ha segnato.
create or replace function private.stamp_done() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r public.responsibilities;
begin
  select * into r from public.responsibilities
   where id = new.responsibility_id and family_id = private.my_family_id();
  if not found then raise exception 'Responsabilità non trovata' using errcode = '42501'; end if;
  if new.period_start > current_date + 1 then
    raise exception 'Non si può segnare fatto in anticipo' using errcode = 'P0001';
  end if;
  new.family_id := r.family_id;
  new.period_start := private.period_start(r.frequency, coalesce(new.period_start, current_date));
  new.member_id := private.assignee(r.id, new.period_start);
  new.done_by := private.my_member_id();
  new.done_at := now();
  return new;
end $$;

create trigger stamp_done before insert on public.responsibility_done
  for each row execute function private.stamp_done();
revoke update on public.responsibility_done from authenticated;

-- Quando qualcuno esce dalla famiglia, esce anche dalle rotazioni.
create or replace function private.drop_from_rotations() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.responsibilities
     set rotation = array_remove(rotation, old.id)
   where family_id = old.family_id and old.id = any(rotation);
  return old;
end $$;
create trigger drop_from_rotations after delete on public.members
  for each row execute function private.drop_from_rotations();

-- ---------------------------------------------------------------------------
-- Casa: menu della settimana con "mi piace"
-- ---------------------------------------------------------------------------

create table public.menu_entries (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null references public.families(id) on delete cascade,
  day         date not null,
  meal        text not null default 'cena' check (meal in ('pranzo', 'cena')),
  dish        text not null check (char_length(btrim(dish)) between 1 and 80),
  notes       text check (char_length(notes) <= 200),
  created_by  uuid references public.members(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (family_id, day, meal)
);

-- Un cuore per persona e per piatto. Il cuore non cancella mai il piatto.
create table public.menu_likes (
  entry_id    uuid not null references public.menu_entries(id) on delete cascade,
  family_id   uuid not null references public.families(id) on delete cascade,
  member_id   uuid not null,
  created_at  timestamptz not null default now(),
  primary key (entry_id, member_id),
  foreign key (family_id, member_id)
    references public.members(family_id, id) on delete cascade
);
create index on public.menu_likes (family_id);

create or replace function private.stamp_like() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.family_id := (select e.family_id from public.menu_entries e
                     where e.id = new.entry_id and e.family_id = private.my_family_id());
  if new.family_id is null then raise exception 'Piatto non trovato' using errcode = '42501'; end if;
  new.member_id := private.my_member_id();
  new.created_at := now();
  return new;
end $$;
create trigger stamp_like before insert on public.menu_likes
  for each row execute function private.stamp_like();
revoke update on public.menu_likes from authenticated;

-- ---------------------------------------------------------------------------
-- Casa: serata a tema (organizzata a turno dai ragazzi) con voti
-- ---------------------------------------------------------------------------

create table public.theme_nights (
  id                   uuid primary key default gen_random_uuid(),
  family_id            uuid not null references public.families(id) on delete cascade,
  night_on             date not null,
  organizer_member_id  uuid,
  theme                text not null check (char_length(btrim(theme)) between 1 and 80),
  menu                 text not null default '' check (char_length(menu) <= 400),
  budget_cents         int check (budget_cents between 0 and 100000),
  playlist             text not null default '' check (char_length(playlist) <= 300),
  film                 text not null default '' check (char_length(film) <= 120),
  notes                text not null default '' check (char_length(notes) <= 500),
  created_by           uuid references public.members(id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (family_id, night_on),
  foreign key (family_id, organizer_member_id)
    references public.members(family_id, id) on delete set null (organizer_member_id)
);

create table public.theme_votes (
  night_id    uuid not null references public.theme_nights(id) on delete cascade,
  family_id   uuid not null references public.families(id) on delete cascade,
  member_id   uuid not null,
  stars       int not null check (stars between 1 and 5),
  comment     text check (char_length(comment) <= 200),
  created_at  timestamptz not null default now(),
  primary key (night_id, member_id),
  foreign key (family_id, member_id)
    references public.members(family_id, id) on delete cascade
);
create index on public.theme_votes (family_id);

-- Si vota solo una serata già fatta, solo per sé.
create or replace function private.stamp_vote() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n public.theme_nights;
begin
  select * into n from public.theme_nights
   where id = new.night_id and family_id = private.my_family_id();
  if not found then raise exception 'Serata non trovata' using errcode = '42501'; end if;
  if n.night_on > current_date then
    raise exception 'Si vota dopo la serata' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and (new.night_id, new.member_id, new.family_id)
                          is distinct from (old.night_id, old.member_id, old.family_id) then
    raise exception 'Voto non spostabile' using errcode = '42501';
  end if;
  new.family_id := n.family_id;
  new.member_id := private.my_member_id();
  return new;
end $$;
create trigger stamp_vote before insert or update on public.theme_votes
  for each row execute function private.stamp_vote();

-- Chi organizza può cambiare tutto tranne data e organizzatore (li decidono i genitori).
create or replace function private.theme_night_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.is_parent() then return new; end if;
  if (new.night_on, new.organizer_member_id) is distinct from (old.night_on, old.organizer_member_id) then
    raise exception 'Data e organizzatore li cambiano i genitori' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger theme_night_guard before update on public.theme_nights
  for each row execute function private.theme_night_guard();

-- ---------------------------------------------------------------------------
-- Trigger comuni (autore, limite anti-abuso, ultima modifica, proprietà bloccata)
-- ---------------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['responsibilities', 'menu_entries', 'theme_nights'] loop
    execute format('create trigger stamp_owner before insert on public.%I
                    for each row execute function private.stamp_owner()', t);
    execute format('create trigger rate_limit before insert on public.%I
                    for each row execute function private.rate_limit()', t);
    execute format('create trigger touch_updated_at before update on public.%I
                    for each row execute function private.touch_updated_at()', t);
    execute format('create trigger freeze_ownership before update on public.%I
                    for each row execute function private.freeze_ownership()', t);
  end loop;
end $$;

-- La rotazione si controlla dopo che il server ha messo family_id (i trigger vanno in ordine alfabetico).
create trigger zz_check_rotation before insert or update on public.responsibilities
  for each row execute function private.check_rotation();

grant execute on all functions in schema private to authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.responsibilities     enable row level security;
alter table public.responsibility_done  enable row level security;
alter table public.menu_entries         enable row level security;
alter table public.menu_likes           enable row level security;
alter table public.theme_nights         enable row level security;
alter table public.theme_votes          enable row level security;

revoke all on public.responsibilities, public.responsibility_done, public.menu_entries,
              public.menu_likes, public.theme_nights, public.theme_votes from anon;

-- responsabilità: le vede tutta la famiglia, le decidono i genitori.
create policy "responsabilità: leggo" on public.responsibilities
  for select to authenticated using (family_id = private.my_family_id());
create policy "responsabilità: genitori scrivono" on public.responsibilities
  for all to authenticated
  using (family_id = private.my_family_id() and private.is_parent())
  with check (family_id = private.my_family_id() and private.is_parent());

-- fatto: lo segna chi ha il turno (o un genitore); lo annulla chi l'ha segnato o un genitore.
create policy "fatto: leggo" on public.responsibility_done
  for select to authenticated using (family_id = private.my_family_id());
create policy "fatto: segno" on public.responsibility_done
  for insert to authenticated with check (
    family_id = private.my_family_id()
    and (private.is_parent() or member_id = private.my_member_id())
  );
create policy "fatto: annullo" on public.responsibility_done
  for delete to authenticated using (
    family_id = private.my_family_id()
    and (private.is_parent() or done_by = private.my_member_id())
  );

-- menu: tutti propongono; modifica o cancella chi l'ha proposto o un genitore.
create policy "menu: leggo" on public.menu_entries
  for select to authenticated using (family_id = private.my_family_id());
create policy "menu: propongo" on public.menu_entries
  for insert to authenticated with check (family_id = private.my_family_id());
create policy "menu: modifico" on public.menu_entries
  for update to authenticated
  using (family_id = private.my_family_id()
         and (private.is_parent() or created_by = private.my_member_id()))
  with check (family_id = private.my_family_id());
create policy "menu: tolgo" on public.menu_entries
  for delete to authenticated
  using (family_id = private.my_family_id()
         and (private.is_parent() or created_by = private.my_member_id()));

create policy "cuori: leggo" on public.menu_likes
  for select to authenticated using (family_id = private.my_family_id());
create policy "cuori: metto il mio" on public.menu_likes
  for insert to authenticated with check (
    family_id = private.my_family_id() and member_id = private.my_member_id());
create policy "cuori: tolgo il mio" on public.menu_likes
  for delete to authenticated using (
    family_id = private.my_family_id() and member_id = private.my_member_id());

-- serate: i genitori creano e assegnano; chi organizza la riempie.
create policy "serate: leggo" on public.theme_nights
  for select to authenticated using (family_id = private.my_family_id());
create policy "serate: creo" on public.theme_nights
  for insert to authenticated with check (
    family_id = private.my_family_id()
    and (private.is_parent() or organizer_member_id = private.my_member_id()));
create policy "serate: modifico" on public.theme_nights
  for update to authenticated
  using (family_id = private.my_family_id()
         and (private.is_parent() or organizer_member_id = private.my_member_id()))
  with check (family_id = private.my_family_id());
create policy "serate: elimino" on public.theme_nights
  for delete to authenticated
  using (family_id = private.my_family_id() and private.is_parent());

create policy "voti: leggo" on public.theme_votes
  for select to authenticated using (family_id = private.my_family_id());
create policy "voti: voto" on public.theme_votes
  for insert to authenticated with check (
    family_id = private.my_family_id() and member_id = private.my_member_id());
create policy "voti: cambio il mio" on public.theme_votes
  for update to authenticated
  using (family_id = private.my_family_id() and member_id = private.my_member_id())
  with check (family_id = private.my_family_id() and member_id = private.my_member_id());
create policy "voti: tolgo il mio" on public.theme_votes
  for delete to authenticated
  using (family_id = private.my_family_id() and member_id = private.my_member_id());

-- ---------------------------------------------------------------------------
-- Tempo reale
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table
      public.responsibilities, public.responsibility_done, public.menu_entries,
      public.menu_likes, public.theme_nights, public.theme_votes;
  end if;
end $$;
