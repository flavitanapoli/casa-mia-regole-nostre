-- Sezioni attivabili per famiglia: ogni famiglia accende solo quello che le serve.
-- Spegnere una sezione la nasconde nell'app e nei promemoria; i dati restano.
alter table public.families
  add column sections text[] not null
    default array['scuola','spesa','turni','riordino','serata','soldi','regole']
    check (sections <@ array['scuola','spesa','turni','riordino','menu','serata','soldi','regole']);

create or replace function private.has_section(p_family uuid, p_section text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p_section = any(f.sections) from public.families f where f.id = p_family), false)
$$;
revoke execute on function private.has_section(uuid, text) from public, anon;

-- Solo i genitori scelgono le sezioni (niente PIN: è una scelta di comodità, non tocca dati).
create or replace function public.set_family_sections(p_sections text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare fam uuid := private.my_family_id(); clean text[];
begin
  if fam is null or not private.is_parent() then
    raise exception 'Solo un genitore può scegliere le sezioni' using errcode = '42501';
  end if;
  select coalesce(array_agg(distinct s order by s), '{}') into clean from unnest(p_sections) s;
  if not clean <@ array['scuola','spesa','turni','riordino','menu','serata','soldi','regole'] then
    raise exception 'Sezione non valida' using errcode = '22023';
  end if;
  update public.families set sections = clean where id = fam;
  perform private.log('sezioni_cambiate', jsonb_build_object('sezioni', clean));
end $$;
revoke execute on function public.set_family_sections(text[]) from public, anon;
grant execute on function public.set_family_sections(text[]) to authenticated;

-- Promemoria: non contano le cose delle sezioni spente.
create or replace function private.reminder_count(p_member uuid, p_slot text, p_day date) returns int
language plpgsql stable security definer set search_path = '' as $$
declare m public.members; n int := 0; k int;
begin
  select * into m from public.members where id = p_member;
  if p_slot = 'mattina' then
    select count(*) into k from public.agenda_items a
     where a.family_id = m.family_id and a.day = p_day and not a.done
       and (a.kind not in ('verifica', 'studio', 'materiale') or private.has_section(m.family_id, 'scuola'))
       and (a.concerns_member_id = m.id or a.concerns_member_id is null
            or (m.role = 'parent' and a.driver_member_id = m.id));
    n := n + k;
    if private.has_section(m.family_id, 'turni') then
      select count(*) into k from public.responsibilities r
       where r.family_id = m.family_id and r.active
         and private.rotation_pick(r.rotation, r.rotation_start, r.frequency, p_day) = m.id
         and not exists (select 1 from public.responsibility_done d
                         where d.responsibility_id = r.id
                           and d.period_start = private.period_start(r.frequency, p_day));
      n := n + k;
    end if;
    if private.has_section(m.family_id, 'riordino') then
      select count(*) into k from public.tidy_tasks t
       where t.family_id = m.family_id and t.active
         and private.rotation_pick(t.rotation, t.rotation_start, t.frequency, p_day) = m.id;
      n := n + k;
      if m.role = 'parent' then
        select count(*) into k from public.tidy_runs r where r.family_id = m.family_id and r.status = 'in_attesa';
        n := n + k;
      end if;
    end if;
    if m.role = 'parent' and private.has_section(m.family_id, 'soldi') then
      select count(*) into k from public.extra_jobs j where j.family_id = m.family_id and j.status in ('proposto', 'fatto');
      n := n + k;
    end if;
  else
    select count(*) into k from public.agenda_items a
     where a.family_id = m.family_id and a.day = p_day + 1 and not a.done
       and a.kind in ('verifica', 'scadenza', 'materiale')
       and (a.kind = 'scadenza' or private.has_section(m.family_id, 'scuola'))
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
revoke execute on function private.reminder_count(uuid, text, date) from public, authenticated;
