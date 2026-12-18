-- Casa mia, regole nostre — Fase 3
-- Riordino lampo: stesso compito a rotazione tra i ragazzi, timer misurato dal server,
--   tempo valido solo dopo la conferma di un genitore, classifica per compito.
-- Soldi: paghetta, lavoretti extra concordati, rimborsi tra membri,
--   obiettivi di risparmio, budget di famiglia (solo genitori, modifiche con PIN).

-- ---------------------------------------------------------------------------
-- Rotazione: una sola regola per tutte le tabelle a turni
-- ---------------------------------------------------------------------------
create or replace function private.rotation_pick(p_rotation uuid[], p_start date, p_frequency text, p_day date)
returns uuid language sql immutable set search_path = '' as $$
  select case when coalesce(cardinality(p_rotation), 0) = 0 then null else
    p_rotation[1 + (
      (case when p_frequency = 'giornaliera'
            then p_day - p_start
            else (private.period_start('settimanale', p_day)
                  - private.period_start('settimanale', p_start)) / 7 end)
      % cardinality(p_rotation) + cardinality(p_rotation)) % cardinality(p_rotation)]
  end
$$;

create or replace function private.assignee(p_responsibility uuid, p_day date) returns uuid
language sql stable security definer set search_path = '' as $$
  select private.rotation_pick(r.rotation, r.rotation_start, r.frequency, p_day)
  from public.responsibilities r where r.id = p_responsibility
$$;

-- ---------------------------------------------------------------------------
-- Riordino lampo
-- ---------------------------------------------------------------------------
create table public.tidy_tasks (
  id              uuid primary key default gen_random_uuid(),
  family_id       uuid not null references public.families(id) on delete cascade,
  title           text not null check (char_length(btrim(title)) between 1 and 60),
  icon            text not null default 'pulizie' check (icon ~ '^[a-z_]{1,30}$'),
  frequency       text not null default 'giornaliera' check (frequency in ('giornaliera', 'settimanale')),
  rotation        uuid[] not null default '{}' check (cardinality(rotation) <= 12),
  rotation_start  date not null default current_date,
  active          boolean not null default true,
  created_by      uuid references public.members(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index on public.tidy_tasks (family_id);

create table public.tidy_runs (
  id           uuid primary key default gen_random_uuid(),
  family_id    uuid not null references public.families(id) on delete cascade,
  task_id      uuid not null references public.tidy_tasks(id) on delete cascade,
  member_id    uuid not null,
  started_at   timestamptz not null default now(),
  finished_at  timestamptz,
  seconds      int check (seconds between 1 and 7200),
  status       text not null default 'in_corso'
               check (status in ('in_corso', 'in_attesa', 'confermato', 'respinto')),
  decided_by   uuid references public.members(id) on delete set null,
  decided_at   timestamptz,
  note         text check (char_length(note) <= 200),
  foreign key (family_id, member_id) references public.members(family_id, id) on delete cascade
);
create index on public.tidy_runs (family_id, task_id);
create unique index tidy_one_running on public.tidy_runs (member_id) where status = 'in_corso';

-- Partenza: chi corre e quando lo decide il server; solo chi ha il turno oggi.
create or replace function private.tidy_start() returns trigger
language plpgsql security definer set search_path = '' as $$
declare t public.tidy_tasks; n int;
begin
  select * into t from public.tidy_tasks
   where id = new.task_id and family_id = private.my_family_id() and active;
  if not found then raise exception 'Compito non trovato' using errcode = '42501'; end if;
  new.family_id := t.family_id;
  new.member_id := private.my_member_id();
  if private.rotation_pick(t.rotation, t.rotation_start, t.frequency, current_date) is distinct from new.member_id then
    raise exception 'Oggi non è il tuo turno per questo compito' using errcode = '42501';
  end if;
  select count(*) into n from public.tidy_runs
   where member_id = new.member_id and started_at > now() - interval '1 hour';
  if n >= 10 then raise exception 'Troppi tentativi, riprova più tardi' using errcode = 'P0001'; end if;
  new.started_at := now();
  new.finished_at := null; new.seconds := null;
  new.status := 'in_corso';
  new.decided_by := null; new.decided_at := null;
  return new;
end $$;
create trigger tidy_start before insert on public.tidy_runs
  for each row execute function private.tidy_start();

-- Passaggi permessi: ragazzo in_corso -> in_attesa (stop del timer, tempo calcolato dal server);
-- genitore in_attesa -> confermato | respinto. Nient'altro.
create or replace function private.tidy_step() returns trigger
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.my_member_id();
begin
  if (new.task_id, new.member_id, new.family_id, new.started_at)
     is distinct from (old.task_id, old.member_id, old.family_id, old.started_at) then
    raise exception 'Non modificabile' using errcode = '42501';
  end if;
  if old.status = 'in_corso' and new.status = 'in_attesa' and old.member_id = me then
    new.finished_at := now();
    new.seconds := greatest(1, round(extract(epoch from (now() - old.started_at)))::int);
    if new.seconds > 7200 then
      raise exception 'Più di due ore: il tempo non vale, riparti' using errcode = 'P0001';
    end if;
    new.decided_by := null; new.decided_at := null;
  elsif old.status = 'in_attesa' and new.status in ('confermato', 'respinto') and private.is_parent() then
    new.finished_at := old.finished_at; new.seconds := old.seconds;
    new.decided_by := me; new.decided_at := now();
  else
    raise exception 'Passaggio non permesso' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger tidy_step before update on public.tidy_runs
  for each row execute function private.tidy_step();

-- Chi esce dalla famiglia esce anche dalle rotazioni del riordino.
create or replace function private.drop_from_rotations() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.responsibilities set rotation = array_remove(rotation, old.id)
   where family_id = old.family_id and old.id = any(rotation);
  update public.tidy_tasks set rotation = array_remove(rotation, old.id)
   where family_id = old.family_id and old.id = any(rotation);
  return old;
end $$;

-- ---------------------------------------------------------------------------
-- Soldi
-- ---------------------------------------------------------------------------

-- Paghetta decisa dai genitori (con PIN).
create table public.allowances (
  id            uuid primary key default gen_random_uuid(),
  family_id     uuid not null references public.families(id) on delete cascade,
  member_id     uuid not null,
  amount_cents  int not null check (amount_cents between 0 and 100000),
  frequency     text not null default 'settimanale' check (frequency in ('settimanale', 'mensile')),
  notes         text check (char_length(notes) <= 200),
  created_by    uuid references public.members(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (member_id),
  foreign key (family_id, member_id) references public.members(family_id, id) on delete cascade
);

-- Paghette date.
create table public.allowance_payments (
  id            uuid primary key default gen_random_uuid(),
  family_id     uuid not null references public.families(id) on delete cascade,
  member_id     uuid not null,
  amount_cents  int not null check (amount_cents between 1 and 100000),
  paid_on       date not null default current_date,
  created_by    uuid references public.members(id) on delete set null,
  created_at    timestamptz not null default now(),
  foreign key (family_id, member_id) references public.members(family_id, id) on delete cascade
);
create index on public.allowance_payments (family_id, member_id);

-- Lavoretti extra retribuiti, concordati prima.
create table public.extra_jobs (
  id            uuid primary key default gen_random_uuid(),
  family_id     uuid not null references public.families(id) on delete cascade,
  member_id     uuid not null,
  title         text not null check (char_length(btrim(title)) between 1 and 80),
  amount_cents  int not null check (amount_cents between 0 and 100000),
  status        text not null default 'proposto'
                check (status in ('proposto', 'concordato', 'fatto', 'pagato', 'rifiutato')),
  created_by    uuid references public.members(id) on delete set null,
  decided_by    uuid references public.members(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  foreign key (family_id, member_id) references public.members(family_id, id) on delete cascade
);
create index on public.extra_jobs (family_id);

-- Rimborsi tra membri: debtor deve a creditor.
create table public.reimbursements (
  id            uuid primary key default gen_random_uuid(),
  family_id     uuid not null references public.families(id) on delete cascade,
  debtor_id     uuid not null,
  creditor_id   uuid not null,
  title         text not null check (char_length(btrim(title)) between 1 and 80),
  amount_cents  int not null check (amount_cents between 1 and 100000),
  status        text not null default 'aperto' check (status in ('aperto', 'saldato', 'annullato')),
  created_by    uuid references public.members(id) on delete set null,
  closed_at     timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (debtor_id <> creditor_id),
  foreign key (family_id, debtor_id) references public.members(family_id, id) on delete cascade,
  foreign key (family_id, creditor_id) references public.members(family_id, id) on delete cascade
);
create index on public.reimbursements (family_id);

-- Obiettivi di risparmio: li gestisce il ragazzo, i genitori vedono e possono aiutare.
create table public.savings_goals (
  id            uuid primary key default gen_random_uuid(),
  family_id     uuid not null references public.families(id) on delete cascade,
  member_id     uuid not null,
  title         text not null check (char_length(btrim(title)) between 1 and 80),
  target_cents  int not null check (target_cents between 1 and 10000000),
  saved_cents   int not null default 0 check (saved_cents between 0 and 10000000),
  done_at       timestamptz,
  created_by    uuid references public.members(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  foreign key (family_id, member_id) references public.members(family_id, id) on delete cascade
);
create index on public.savings_goals (family_id);

-- Budget di famiglia: solo genitori. Le voci si cambiano con il PIN, le spese no.
create table public.budgets (
  id             uuid primary key default gen_random_uuid(),
  family_id      uuid not null references public.families(id) on delete cascade,
  title          text not null check (char_length(btrim(title)) between 1 and 60),
  monthly_cents  int not null check (monthly_cents between 0 and 10000000),
  active         boolean not null default true,
  created_by     uuid references public.members(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create table public.budget_expenses (
  id            uuid primary key default gen_random_uuid(),
  family_id     uuid not null references public.families(id) on delete cascade,
  budget_id     uuid not null references public.budgets(id) on delete cascade,
  amount_cents  int not null check (amount_cents between 1 and 10000000),
  spent_on      date not null default current_date,
  note          text check (char_length(note) <= 120),
  created_by    uuid references public.members(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index on public.budget_expenses (family_id, spent_on);

-- Lavoretti: il ragazzo propone per sé; il genitore concorda, rifiuta, paga.
-- Il ragazzo può solo dire "fatto" su un lavoretto concordato.
create or replace function private.job_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if not private.is_parent() then
      new.member_id := private.my_member_id();
      new.status := 'proposto';
    elsif new.status not in ('proposto', 'concordato') then
      new.status := 'concordato';
    end if;
    if new.status = 'concordato' then new.decided_by := private.my_member_id(); else new.decided_by := null; end if;
    return new;
  end if;
  if (new.member_id, new.family_id) is distinct from (old.member_id, old.family_id) then
    raise exception 'Non modificabile' using errcode = '42501';
  end if;
  if private.is_parent() then
    if new.status is distinct from old.status then new.decided_by := private.my_member_id(); end if;
    return new;
  end if;
  -- ragazzo
  if (new.title, new.amount_cents) is distinct from (old.title, old.amount_cents) and old.status <> 'proposto' then
    raise exception 'Cifra e lavoro, una volta concordati, li cambia un genitore' using errcode = '42501';
  end if;
  if new.status is distinct from old.status
     and not (old.status = 'concordato' and new.status = 'fatto') then
    raise exception 'Puoi solo segnare come fatto un lavoretto concordato' using errcode = '42501';
  end if;
  new.decided_by := old.decided_by;
  return new;
end $$;
create trigger job_guard before insert or update on public.extra_jobs
  for each row execute function private.job_guard();

-- Rimborsi: si chiude solo come creditore (o genitore); si annulla come chi l'ha creato (o genitore).
create or replace function private.reimb_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.my_member_id();
begin
  if tg_op = 'INSERT' then
    new.status := 'aperto'; new.closed_at := null;
    return new;
  end if;
  if (new.debtor_id, new.creditor_id, new.amount_cents, new.title, new.family_id)
     is distinct from (old.debtor_id, old.creditor_id, old.amount_cents, old.title, old.family_id) then
    raise exception 'Per cambiare un rimborso, annullalo e rifallo' using errcode = '42501';
  end if;
  if new.status is distinct from old.status then
    if old.status <> 'aperto' then raise exception 'Già chiuso' using errcode = 'P0001'; end if;
    if new.status = 'saldato' and not (me = old.creditor_id or private.is_parent()) then
      raise exception 'Lo segna saldato chi riceve i soldi' using errcode = '42501';
    end if;
    if new.status = 'annullato' and not (me = old.created_by or private.is_parent()) then
      raise exception 'Lo annulla chi l''ha scritto' using errcode = '42501';
    end if;
    new.closed_at := now();
  end if;
  return new;
end $$;
create trigger reimb_guard before insert or update on public.reimbursements
  for each row execute function private.reimb_guard();

-- Risparmio: il ragazzo crea solo per sé.
create or replace function private.goal_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_parent() then new.member_id := private.my_member_id(); end if;
  if tg_op = 'UPDATE' and new.member_id is distinct from old.member_id then
    raise exception 'Non modificabile' using errcode = '42501';
  end if;
  if new.saved_cents >= new.target_cents and new.done_at is null then new.done_at := now(); end if;
  if new.saved_cents < new.target_cents then new.done_at := null; end if;
  return new;
end $$;
create trigger goal_guard before insert or update on public.savings_goals
  for each row execute function private.goal_guard();

-- Spese a budget: la voce deve essere della famiglia.
create or replace function private.expense_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.budgets b where b.id = new.budget_id and b.family_id = new.family_id) then
    raise exception 'Voce di budget non trovata' using errcode = '42501';
  end if;
  return new;
end $$;
-- (gira dopo stamp_owner, che mette family_id: ordine alfabetico dei trigger)
create trigger zz_expense_guard before insert or update on public.budget_expenses
  for each row execute function private.expense_guard();

-- Registro: paghetta e budget sono azioni delicate.
create or replace function private.money_log() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'allowances' then
    perform private.log(case tg_op when 'DELETE' then 'paghetta_tolta' else 'paghetta_impostata' end,
      jsonb_build_object('membro', coalesce(new.member_id, old.member_id),
                         'importo', case when tg_op = 'DELETE' then old.amount_cents else new.amount_cents end));
  elsif tg_table_name = 'budgets' then
    perform private.log(case tg_op when 'INSERT' then 'budget_creato' when 'DELETE' then 'budget_eliminato' else 'budget_modificato' end,
      jsonb_build_object('voce', coalesce(new.title, old.title)));
  end if;
  return null;
end $$;
create trigger money_log after insert or update or delete on public.allowances
  for each row execute function private.money_log();
create trigger money_log after insert or update or delete on public.budgets
  for each row execute function private.money_log();

-- ---------------------------------------------------------------------------
-- Trigger comuni
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['tidy_tasks', 'allowances', 'allowance_payments', 'extra_jobs', 'reimbursements',
                           'savings_goals', 'budgets', 'budget_expenses'] loop
    execute format('create trigger stamp_owner before insert on public.%I
                    for each row execute function private.stamp_owner()', t);
    execute format('create trigger rate_limit before insert on public.%I
                    for each row execute function private.rate_limit()', t);
    execute format('create trigger freeze_ownership before update on public.%I
                    for each row execute function private.freeze_ownership()', t);
  end loop;
  foreach t in array array['tidy_tasks', 'allowances', 'extra_jobs', 'reimbursements', 'savings_goals', 'budgets'] loop
    execute format('create trigger touch_updated_at before update on public.%I
                    for each row execute function private.touch_updated_at()', t);
  end loop;
end $$;
create trigger zz_check_rotation before insert or update on public.tidy_tasks
  for each row execute function private.check_rotation();

grant execute on all functions in schema private to authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.tidy_tasks          enable row level security;
alter table public.tidy_runs           enable row level security;
alter table public.allowances          enable row level security;
alter table public.allowance_payments  enable row level security;
alter table public.extra_jobs          enable row level security;
alter table public.reimbursements      enable row level security;
alter table public.savings_goals       enable row level security;
alter table public.budgets             enable row level security;
alter table public.budget_expenses     enable row level security;

revoke all on public.tidy_tasks, public.tidy_runs, public.allowances, public.allowance_payments,
              public.extra_jobs, public.reimbursements, public.savings_goals, public.budgets,
              public.budget_expenses from anon;

-- Riordino: compiti decisi dai genitori, visibili a tutti; classifica visibile a tutti.
create policy "riordino: leggo" on public.tidy_tasks
  for select to authenticated using (family_id = private.my_family_id());
create policy "riordino: genitori scrivono" on public.tidy_tasks
  for all to authenticated
  using (family_id = private.my_family_id() and private.is_parent())
  with check (family_id = private.my_family_id() and private.is_parent());

create policy "tempi: leggo" on public.tidy_runs
  for select to authenticated using (family_id = private.my_family_id());
create policy "tempi: parto" on public.tidy_runs
  for insert to authenticated with check (
    family_id = private.my_family_id() and member_id = private.my_member_id());
create policy "tempi: fermo o confermo" on public.tidy_runs
  for update to authenticated
  using (family_id = private.my_family_id()
         and (member_id = private.my_member_id() or private.is_parent()))
  with check (family_id = private.my_family_id());
create policy "tempi: annullo il mio in corso o genitore" on public.tidy_runs
  for delete to authenticated
  using (family_id = private.my_family_id()
         and ((member_id = private.my_member_id() and status = 'in_corso') or private.is_parent()));

-- Paghetta: i genitori la decidono con il PIN; il ragazzo vede la sua.
create policy "paghetta: leggo" on public.allowances
  for select to authenticated using (
    family_id = private.my_family_id() and (private.is_parent() or member_id = private.my_member_id()));
create policy "paghetta: genitore sbloccato scrive" on public.allowances
  for all to authenticated
  using (family_id = private.my_family_id() and private.is_parent() and private.parent_unlocked())
  with check (family_id = private.my_family_id() and private.is_parent() and private.parent_unlocked());

create policy "paghette date: leggo" on public.allowance_payments
  for select to authenticated using (
    family_id = private.my_family_id() and (private.is_parent() or member_id = private.my_member_id()));
create policy "paghette date: genitori segnano" on public.allowance_payments
  for insert to authenticated with check (family_id = private.my_family_id() and private.is_parent());
create policy "paghette date: genitori tolgono" on public.allowance_payments
  for delete to authenticated using (family_id = private.my_family_id() and private.is_parent());
revoke update on public.allowance_payments from authenticated;

create policy "lavoretti: leggo" on public.extra_jobs
  for select to authenticated using (
    family_id = private.my_family_id() and (private.is_parent() or member_id = private.my_member_id()));
create policy "lavoretti: propongo" on public.extra_jobs
  for insert to authenticated with check (
    family_id = private.my_family_id() and (private.is_parent() or member_id = private.my_member_id()));
create policy "lavoretti: aggiorno" on public.extra_jobs
  for update to authenticated
  using (family_id = private.my_family_id() and (private.is_parent() or member_id = private.my_member_id()))
  with check (family_id = private.my_family_id() and (private.is_parent() or member_id = private.my_member_id()));
create policy "lavoretti: tolgo" on public.extra_jobs
  for delete to authenticated using (
    family_id = private.my_family_id()
    and (private.is_parent() or (member_id = private.my_member_id() and status = 'proposto')));

-- Rimborsi: li vedono le due persone coinvolte e i genitori.
-- Si scrive "mi devi" (io creditore) o "ti devo" (io debitore), mai tra due altri (salvo genitori).
create policy "rimborsi: leggo" on public.reimbursements
  for select to authenticated using (
    family_id = private.my_family_id()
    and (private.is_parent() or private.my_member_id() in (debtor_id, creditor_id)));
create policy "rimborsi: scrivo" on public.reimbursements
  for insert to authenticated with check (
    family_id = private.my_family_id()
    and (private.is_parent() or private.my_member_id() in (debtor_id, creditor_id)));
create policy "rimborsi: chiudo" on public.reimbursements
  for update to authenticated
  using (family_id = private.my_family_id()
         and (private.is_parent() or private.my_member_id() in (debtor_id, creditor_id)))
  with check (family_id = private.my_family_id());
revoke delete on public.reimbursements from authenticated;

create policy "risparmio: leggo" on public.savings_goals
  for select to authenticated using (
    family_id = private.my_family_id() and (private.is_parent() or member_id = private.my_member_id()));
create policy "risparmio: scrivo" on public.savings_goals
  for all to authenticated
  using (family_id = private.my_family_id() and (private.is_parent() or member_id = private.my_member_id()))
  with check (family_id = private.my_family_id() and (private.is_parent() or member_id = private.my_member_id()));

create policy "budget: genitori leggono" on public.budgets
  for select to authenticated using (family_id = private.my_family_id() and private.is_parent());
create policy "budget: genitore sbloccato crea" on public.budgets
  for insert to authenticated with check (
    family_id = private.my_family_id() and private.is_parent() and private.parent_unlocked());
create policy "budget: genitore sbloccato modifica" on public.budgets
  for update to authenticated
  using (family_id = private.my_family_id() and private.is_parent() and private.parent_unlocked())
  with check (family_id = private.my_family_id());
create policy "budget: genitore sbloccato elimina" on public.budgets
  for delete to authenticated
  using (family_id = private.my_family_id() and private.is_parent() and private.parent_unlocked());

create policy "spese: genitori" on public.budget_expenses
  for all to authenticated
  using (family_id = private.my_family_id() and private.is_parent())
  with check (family_id = private.my_family_id() and private.is_parent());

-- ---------------------------------------------------------------------------
-- Tempo reale
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table
      public.tidy_tasks, public.tidy_runs, public.allowances, public.allowance_payments,
      public.extra_jobs, public.reimbursements, public.savings_goals, public.budgets, public.budget_expenses;
  end if;
end $$;
