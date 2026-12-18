-- Casa mia, regole nostre — Fase 4: privacy e sicurezza dell'account
-- * verifica in due passaggi (2FA) per i genitori: se attiva, l'area genitori
--   si apre solo con una sessione verificata con il codice (aal2);
-- * PIN dimenticato: si reimposta solo subito dopo aver rifatto l'accesso con la password;
-- * scarica i miei dati / scarica i dati della famiglia (con PIN);
-- * elimina il mio account / elimina la famiglia (con PIN e conferma scritta).

-- ---------------------------------------------------------------------------
-- 2FA
-- ---------------------------------------------------------------------------
-- Vero se l'utente non ha la 2FA attiva, oppure se la sessione è già verificata con il codice.
create or replace function private.mfa_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f
                     where f.user_id = auth.uid() and f.status::text = 'verified')
$$;

create or replace function private.parent_unlocked() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select p.unlocked_until > now()
    from private.parent_pins p
    join public.members m on m.id = p.member_id
    where m.user_id = auth.uid() and m.role = 'parent'
  ), false) and private.mfa_ok()
$$;

create or replace function public.unlock_parent_area(p_pin text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_member uuid; v_row private.parent_pins;
begin
  select id into v_member from public.members where user_id = auth.uid() and role = 'parent';
  if v_member is null then raise exception 'Solo per i genitori' using errcode = '42501'; end if;
  if not private.mfa_ok() then
    raise exception 'Prima inserisci il codice della verifica in due passaggi' using errcode = '42501';
  end if;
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

create or replace function public.parent_area_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'has_pin', p.member_id is not null,
    'unlocked', coalesce(p.unlocked_until > now(), false) and private.mfa_ok(),
    'unlocked_until', p.unlocked_until,
    'mfa_needed', not private.mfa_ok())
  from public.members m
  left join private.parent_pins p on p.member_id = m.id
  where m.user_id = auth.uid() and m.role = 'parent'
$$;

-- Registro: chi attiva o toglie la 2FA (lo chiama l'app dopo l'operazione).
create or replace function public.note_mfa_change(p_enabled boolean) returns void
language sql security definer set search_path = '' as $$
  select private.log(case when p_enabled then '2fa_attivata' else '2fa_disattivata' end)
$$;

-- ---------------------------------------------------------------------------
-- PIN dimenticato
-- ---------------------------------------------------------------------------
-- Vero se l'utente ha inserito password o codice negli ultimi 10 minuti
-- (non basta una sessione rimasta aperta sul telefono).
create or replace function private.recent_login() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) a
    where a ->> 'method' in ('password', 'totp', 'otp', 'recovery', 'magiclink')
      and (a ->> 'timestamp')::bigint > extract(epoch from now() - interval '10 minutes')
  )
$$;

create or replace function public.reset_parent_pin(p_new_pin text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_member uuid;
begin
  select id into v_member from public.members where user_id = auth.uid() and role = 'parent';
  if v_member is null then raise exception 'Solo per i genitori' using errcode = '42501'; end if;
  if not private.recent_login() then
    raise exception 'Per sicurezza, rifai l''accesso con la password e riprova subito' using errcode = '42501';
  end if;
  if not private.mfa_ok() then
    raise exception 'Prima inserisci il codice della verifica in due passaggi' using errcode = '42501';
  end if;
  if p_new_pin !~ '^[0-9]{4,6}$' then
    raise exception 'Il PIN deve avere da 4 a 6 cifre' using errcode = 'P0001';
  end if;
  insert into private.parent_pins (member_id, pin_hash)
    values (v_member, extensions.crypt(p_new_pin, extensions.gen_salt('bf', 8)))
  on conflict (member_id) do update
    set pin_hash = excluded.pin_hash, failed_attempts = 0, locked_until = null, unlocked_until = null;
  perform private.log('pin_reimpostato');
end $$;

-- ---------------------------------------------------------------------------
-- Scarica i dati
-- ---------------------------------------------------------------------------
-- Tabelle con dati di famiglia (per l'esportazione completa). Gli inviti escono senza impronta del codice.
create or replace function private.family_tables() returns text[]
language sql immutable set search_path = '' as $$
  select array['members', 'agenda_items', 'paperwork', 'shopping_items', 'agreements', 'agreement_versions',
               'agreement_proposals', 'audit_log', 'responsibilities', 'responsibility_done', 'menu_entries',
               'menu_likes', 'theme_nights', 'theme_votes', 'tidy_tasks', 'tidy_runs', 'allowances',
               'allowance_payments', 'extra_jobs', 'reimbursements', 'savings_goals', 'budgets', 'budget_expenses']
$$;

-- I miei dati: tutto ciò che mi riguarda o che ho scritto io.
create or replace function public.export_my_data() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.members; out jsonb; t text; part jsonb; cond text;
begin
  select * into me from public.members where user_id = auth.uid();
  if not found then raise exception 'Non fai parte di nessuna famiglia' using errcode = '42501'; end if;
  out := jsonb_build_object(
    'esportato_il', now(),
    'account', jsonb_build_object('email', (select u.email from auth.users u where u.id = auth.uid())),
    'famiglia', (select f.name from public.families f where f.id = me.family_id));
  foreach t in array private.family_tables() loop
    if t = 'audit_log' then continue; end if;
    -- tutte le colonne che possono indicare me
    select string_agg(format('%I = $1', c.column_name), ' or ') into cond
      from information_schema.columns c
     where c.table_schema = 'public' and c.table_name = t and c.data_type = 'uuid'
       and c.column_name in ('id', 'member_id', 'created_by', 'concerns_member_id', 'driver_member_id',
                             'done_by', 'proposed_by', 'responded_by', 'updated_by', 'organizer_member_id',
                             'debtor_id', 'creditor_id', 'decided_by', 'changed_by')
       and (t = 'members' or c.column_name <> 'id');
    if cond is null then continue; end if;
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]'') from public.%I x where x.family_id = $2 and (%s)', t, cond)
      into part using me.id, me.family_id;
    out := out || jsonb_build_object(t, part);
  end loop;
  return out;
end $$;

-- Tutti i dati della famiglia: solo genitore con PIN.
create or replace function public.export_family_data() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare fam uuid := private.my_family_id(); out jsonb; t text; part jsonb;
begin
  if not (private.is_parent() and private.parent_unlocked()) then
    raise exception 'Inserisci il PIN genitori' using errcode = '42501';
  end if;
  out := jsonb_build_object('esportato_il', now(),
    'famiglia', (select to_jsonb(f) from public.families f where f.id = fam),
    'inviti', (select coalesce(jsonb_agg(jsonb_build_object('nome', i.display_name, 'ruolo', i.role,
               'creato', i.created_at, 'scadenza', i.expires_at, 'usato', i.used_at, 'revocato', i.revoked_at)), '[]')
               from public.invites i where i.family_id = fam));
  foreach t in array private.family_tables() loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]'') from public.%I x where x.family_id = $1', t)
      into part using fam;
    out := out || jsonb_build_object(t, part);
  end loop;
  perform private.log('dati_famiglia_esportati');
  return out;
end $$;

-- ---------------------------------------------------------------------------
-- Eliminazioni
-- ---------------------------------------------------------------------------
-- Elimina il mio account. I genitori devono avere il PIN sbloccato.
-- Chi ha creato la famiglia passa il ruolo all'altro genitore; se è l'unico genitore
-- e ci sono ancora ragazzi, deve eliminare la famiglia (i ragazzi non restano senza adulti).
create or replace function public.delete_my_account(p_confirm text) returns void
language plpgsql security definer set search_path = '' as $$
declare me public.members; other_parent uuid; others int;
begin
  if coalesce(upper(btrim(p_confirm)), '') <> 'ELIMINA' then
    raise exception 'Scrivi ELIMINA per confermare' using errcode = 'P0001';
  end if;
  select * into me from public.members where user_id = auth.uid();
  if found then
    if me.role = 'parent' and not private.parent_unlocked() then
      raise exception 'Inserisci il PIN genitori' using errcode = '42501';
    end if;
    select count(*) into others from public.members where family_id = me.family_id and id <> me.id;
    select id into other_parent from public.members
     where family_id = me.family_id and id <> me.id and role = 'parent' order by created_at limit 1;
    if me.role = 'parent' and other_parent is null and others > 0 then
      raise exception 'Sei l''unico genitore: per uscire elimina la famiglia' using errcode = 'P0001';
    end if;
    if others = 0 then
      delete from public.families where id = me.family_id;
    else
      if me.is_admin then update public.members set is_admin = true where id = other_parent; end if;
      perform private.log('account_eliminato', jsonb_build_object('nome', me.display_name, 'ruolo', me.role));
    end if;
  end if;
  delete from auth.users where id = auth.uid();
end $$;

-- Elimina la famiglia: tutti i dati e gli account dei ragazzi e di chi la elimina.
-- Gli altri genitori restano con un account vuoto (possono crearne una nuova o eliminarlo).
create or replace function public.delete_family(p_family_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare fam public.families; ids uuid[];
begin
  if not (private.is_parent() and private.parent_unlocked()) then
    raise exception 'Inserisci il PIN genitori' using errcode = '42501';
  end if;
  select * into fam from public.families where id = private.my_family_id();
  if lower(btrim(coalesce(p_family_name, ''))) <> lower(btrim(fam.name)) then
    raise exception 'Il nome della famiglia non corrisponde' using errcode = 'P0001';
  end if;
  select array_agg(user_id) into ids from public.members
   where family_id = fam.id and (role = 'teen' or user_id = auth.uid());
  delete from public.families where id = fam.id;
  delete from auth.users where id = any(ids);
end $$;

revoke execute on function public.note_mfa_change(boolean), public.reset_parent_pin(text),
  public.export_my_data(), public.export_family_data(), public.delete_my_account(text),
  public.delete_family(text) from public, anon;
grant execute on function public.note_mfa_change(boolean), public.reset_parent_pin(text),
  public.export_my_data(), public.export_family_data(), public.delete_my_account(text),
  public.delete_family(text) to authenticated;
grant execute on all functions in schema private to authenticated;

-- ---------------------------------------------------------------------------
-- Correzioni: quando un membro esce, il database azzera i suoi riferimenti.
-- I controlli non devono scambiarlo per una modifica fatta a mano.
-- ---------------------------------------------------------------------------
create or replace function private.member_gone(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_id is not null and not exists (select 1 from public.members m where m.id = p_id)
$$;

create or replace function private.theme_night_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.is_parent() then return new; end if;
  if new.organizer_member_id is null and private.member_gone(old.organizer_member_id)
     and new.night_on = old.night_on then
    return new;
  end if;
  if (new.night_on, new.organizer_member_id) is distinct from (old.night_on, old.organizer_member_id) then
    raise exception 'Data e organizzatore li cambiano i genitori' using errcode = '42501';
  end if;
  return new;
end $$;

create or replace function private.proposal_response() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (new.agreement_id, new.proposed_by, new.body, new.family_id, new.created_at, new.respond_by)
     is distinct from
     (old.agreement_id, old.proposed_by, old.body, old.family_id, old.created_at, old.respond_by) then
    raise exception 'La proposta non si può riscrivere' using errcode = '42501';
  end if;
  -- solo l'azzeramento di chi ha risposto (uscito dalla famiglia): lascio com'è
  if new.status = old.status and new.response is not distinct from old.response
     and new.responded_by is null and private.member_gone(old.responded_by) then
    return new;
  end if;
  new.responded_by := private.my_member_id();
  new.responded_at := now();
  return new;
end $$;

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
    new.updated_by := private.my_member_id();
  else
    new.version := old.version;
    -- se cambia solo l'autore perché è uscito, non riscrivo chi ha modificato
    if not (new.updated_by is null and private.member_gone(old.updated_by)) then
      new.updated_by := coalesce(private.my_member_id(), new.updated_by);
    end if;
  end if;
  return new;
end $$;
grant execute on all functions in schema private to authenticated;
