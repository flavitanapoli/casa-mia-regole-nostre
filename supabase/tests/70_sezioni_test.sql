-- Test sezioni attivabili. Parte dallo stato dei test precedenti (famiglia di Anna con Leo).
\set ON_ERROR_STOP 1
\set QUIET 1
\set mamma2 '00000000-0000-0000-0000-0000000000b1'
\set leo    '00000000-0000-0000-0000-0000000000b2'

reset role;
select id as m_leo from members where user_id = :'leo' \gset
select family_id as fam from members where user_id = :'leo' \gset
insert into families (name) values ('Famiglia nuova') returning sections as nuove \gset
select public.t_assert(:'nuove' = '{spesa,turni,serata,soldi,regole}', 'nuove famiglie: scuola, menu, riordino e parliamone spenti di partenza');
delete from families where name = 'Famiglia nuova';
set role authenticated;

select set_config('request.jwt.claim.sub', :'leo', false);
select public.t_assert(public.t_fails($$select public.set_family_sections(array['spesa'])$$), 'un ragazzo non sceglie le sezioni');
select public.t_assert(public.t_fails($$update families set sections = array['spesa']$$) or (select sections from families) <> array['spesa'], 'un ragazzo non cambia le sezioni a mano');

select set_config('request.jwt.claim.sub', :'mamma2', false);
select public.lock_parent_area();
select public.t_assert(public.t_fails($$select public.set_family_sections(array['spesa','inventata'])$$), 'sezione inesistente rifiutata');
select public.set_family_sections(array['spesa','regole','spesa']);
select public.t_assert((select sections from families) = array['regole','spesa'], 'il genitore sceglie, anche senza PIN, doppioni tolti');
select public.t_assert(exists(select 1 from audit_log where action = 'sezioni_cambiate'), 'la scelta finisce nel registro');

-- Promemoria: con Scuola spenta la verifica di domani di Leo non conta
reset role;
select public.t_assert(private.reminder_count(:'m_leo', 'sera', (now() at time zone 'Europe/Rome')::date) = 0, 'scuola spenta: nessun promemoria di verifiche');
update families set sections = array['scuola','regole','spesa'] where id = :'fam';
select public.t_assert(private.reminder_count(:'m_leo', 'sera', (now() at time zone 'Europe/Rome')::date) = 1, 'scuola accesa: la verifica torna a contare');

-- Parliamone spento: Leo non può mandare proposte
set role authenticated;
select set_config('request.jwt.claim.sub', :'leo', false);
select public.t_assert(public.t_fails($$insert into agreement_proposals (body) values ('Posso rientrare alle 24?')$$), 'parliamone spento: niente proposte');
reset role;
update families set sections = array_append(sections, 'parliamone') where id = :'fam';
set role authenticated;
insert into agreement_proposals (body) values ('Posso rientrare alle 24?');
select public.t_assert((select count(*) from agreement_proposals) >= 1, 'parliamone acceso: la proposta passa');
reset role;

-- Lavoretti pagati: spenti di partenza, servono "soldi" e "lavoretti"
set role authenticated;
select set_config('request.jwt.claim.sub', :'leo', false);
select public.t_assert(public.t_fails(format($$insert into extra_jobs (member_id, title, amount_cents) values (%L, 'Lavare la macchina', 1000)$$, :'m_leo')), 'lavoretti spenti: niente proposte di lavoretti');
reset role;
update families set sections = array['soldi','lavoretti'] where id = :'fam';
set role authenticated;
insert into extra_jobs (member_id, title, amount_cents) values (:'m_leo', 'Lavare la macchina', 1000);
select public.t_assert((select count(*) from extra_jobs) = 1, 'lavoretti accesi: la proposta passa');
reset role;
update families set sections = array['lavoretti'] where id = :'fam';
set role authenticated;
select public.t_assert(public.t_fails(format($$insert into extra_jobs (member_id, title, amount_cents) values (%L, 'Altro', 500)$$, :'m_leo')), 'senza Soldi i lavoretti restano spenti');
reset role;

\echo 'TUTTI I TEST SEZIONI SUPERATI'
