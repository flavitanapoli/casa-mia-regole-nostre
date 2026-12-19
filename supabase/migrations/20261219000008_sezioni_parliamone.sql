-- Sezioni: si aggiunge "parliamone" (proposte dei ragazzi sulle regole) e cambiano i valori di partenza.
-- Di partenza spente: scuola (esistono già le app della scuola), menu, parliamone (le regole si discutono a voce),
-- riordino (tolto dall'app: teneva i ragazzi al telefono; il codice resta).
alter table public.families drop constraint if exists families_sections_check;
alter table public.families add constraint families_sections_check
  check (sections <@ array['scuola','spesa','turni','riordino','menu','serata','soldi','regole','parliamone']);
alter table public.families alter column sections set default array['spesa','turni','serata','soldi','regole'];

create or replace function public.set_family_sections(p_sections text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare fam uuid := private.my_family_id(); clean text[];
begin
  if fam is null or not private.is_parent() then
    raise exception 'Solo un genitore può scegliere le sezioni' using errcode = '42501';
  end if;
  select coalesce(array_agg(distinct s order by s), '{}') into clean from unnest(p_sections) s;
  if not clean <@ array['scuola','spesa','turni','riordino','menu','serata','soldi','regole','parliamone'] then
    raise exception 'Sezione non valida' using errcode = '22023';
  end if;
  update public.families set sections = clean where id = fam;
  perform private.log('sezioni_cambiate', jsonb_build_object('sezioni', clean));
end $$;

-- Con "parliamone" spento i ragazzi non possono mandare proposte (il controllo è nel database, non solo nell'app).
create or replace function private.proposal_section_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_section(new.family_id, 'parliamone') then
    raise exception 'Le proposte sono spente in questa famiglia: parlatene a voce' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists zz_proposal_section on public.agreement_proposals;
create trigger zz_proposal_section before insert on public.agreement_proposals
  for each row execute function private.proposal_section_guard();
