-- Sezioni: i lavoretti pagati diventano un interruttore a parte dentro Soldi, spento di partenza.
-- Motivo (Flavita, 19/12): per alcune famiglie pagare un figlio per aiutare in casa è sbagliato;
-- paghetta, risparmi e rimborsi restano in Soldi per tutti.
alter table public.families drop constraint if exists families_sections_check;
alter table public.families add constraint families_sections_check
  check (sections <@ array['scuola','spesa','turni','riordino','menu','serata','soldi','lavoretti','regole','parliamone']);

create or replace function public.set_family_sections(p_sections text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare fam uuid := private.my_family_id(); clean text[];
begin
  if fam is null or not private.is_parent() then
    raise exception 'Solo un genitore può scegliere le sezioni' using errcode = '42501';
  end if;
  select coalesce(array_agg(distinct s order by s), '{}') into clean from unnest(p_sections) s;
  if not clean <@ array['scuola','spesa','turni','riordino','menu','serata','soldi','lavoretti','regole','parliamone'] then
    raise exception 'Sezione non valida' using errcode = '22023';
  end if;
  update public.families set sections = clean where id = fam;
  perform private.log('sezioni_cambiate', jsonb_build_object('sezioni', clean));
end $$;

-- Lavoretti: servono sia "soldi" sia "lavoretti" accesi (controllo nel database, non solo nell'app).
create or replace function private.job_section_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not (private.has_section(new.family_id, 'soldi') and private.has_section(new.family_id, 'lavoretti')) then
    raise exception 'I lavoretti pagati sono spenti in questa famiglia' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists zz_job_section on public.extra_jobs;
create trigger zz_job_section before insert on public.extra_jobs
  for each row execute function private.job_section_guard();

-- Promemoria: i lavoretti da decidere contano solo se i lavoretti sono accesi.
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
    if m.role = 'parent' and private.has_section(m.family_id, 'soldi')
       and private.has_section(m.family_id, 'lavoretti') then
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
