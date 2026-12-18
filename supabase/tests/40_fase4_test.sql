-- Test fase 4: 2FA, PIN dimenticato, esportazione, eliminazioni.
\set ON_ERROR_STOP 1
\set QUIET 1
\set mamma1 '00000000-0000-0000-0000-0000000000a1'
\set papa1  '00000000-0000-0000-0000-0000000000a2'
\set sofia  '00000000-0000-0000-0000-0000000000a3'
\set mamma2 '00000000-0000-0000-0000-0000000000b1'

reset role;
select id as m_sofia from members where user_id = :'sofia' \gset
set role authenticated;

-- ===== 2FA =====
select set_config('request.jwt.claim.sub', :'mamma1', false);
select set_config('request.jwt.claims', '{"aal":"aal1"}', false);
select public.t_assert(public.unlock_parent_area('1234'), 'senza 2FA il PIN basta');
reset role;
insert into auth.mfa_factors (user_id, factor_type, status) values (:'mamma1', 'totp', 'verified');
set role authenticated;
select set_config('request.jwt.claim.sub', :'mamma1', false);
select public.t_assert(not private.parent_unlocked(), 'con 2FA attiva una sessione senza codice non vale');
select public.t_assert(public.t_fails($$select public.unlock_parent_area('1234')$$), 'con 2FA attiva serve il codice prima del PIN');
select public.t_assert((public.parent_area_status() ->> 'mfa_needed')::boolean, 'l''app sa che serve il codice');
select set_config('request.jwt.claims', '{"aal":"aal2"}', false);
select public.t_assert(public.unlock_parent_area('1234'), 'con codice verificato il PIN funziona');
select public.t_assert(private.parent_unlocked(), 'area sbloccata con aal2');

-- ===== PIN dimenticato =====
select set_config('request.jwt.claims', format('{"aal":"aal2","amr":[{"method":"password","timestamp":%s}]}', extract(epoch from now() - interval '2 hours')::bigint), false);
select public.t_assert(public.t_fails($$select public.reset_parent_pin('4321')$$), 'reset PIN rifiutato con accesso vecchio');
select set_config('request.jwt.claims', format('{"aal":"aal1","amr":[{"method":"password","timestamp":%s}]}', extract(epoch from now())::bigint), false);
select public.t_assert(public.t_fails($$select public.reset_parent_pin('4321')$$), 'reset PIN rifiutato senza il codice 2FA');
select set_config('request.jwt.claims', format('{"aal":"aal2","amr":[{"method":"password","timestamp":%s}]}', extract(epoch from now())::bigint), false);
select public.reset_parent_pin('4321');
select public.t_assert(not public.unlock_parent_area('1234') and public.unlock_parent_area('4321'), 'nuovo PIN attivo, vecchio no');
select public.t_assert((select count(*) from audit_log where action = 'pin_reimpostato') = 1, 'reset PIN nel registro');
select set_config('request.jwt.claim.sub', :'sofia', false);
select public.t_assert(public.t_fails($$select public.reset_parent_pin('0000')$$), 'una ragazza non ha PIN da reimpostare');

-- ===== Esportazione =====
select set_config('request.jwt.claims', '{}', false);
select public.export_my_data() as sofia_data \gset
select public.t_assert((:'sofia_data'::jsonb -> 'members' -> 0 ->> 'display_name') = 'Sofia', 'Sofia scarica i suoi dati');
select public.t_assert(jsonb_array_length(:'sofia_data'::jsonb -> 'members') = 1, 'nei dati di Sofia non ci sono gli altri membri');
select public.t_assert(not (:'sofia_data'::jsonb ? 'budgets') or jsonb_array_length(:'sofia_data'::jsonb -> 'budgets') = 0, 'nei dati di Sofia niente budget dei genitori');
select public.t_assert(public.t_fails($$select public.export_family_data()$$), 'una ragazza non scarica i dati di tutta la famiglia');
select set_config('request.jwt.claim.sub', :'mamma1', false);
select set_config('request.jwt.claims', '{"aal":"aal2"}', false);
select public.lock_parent_area();
select public.t_assert(public.t_fails($$select public.export_family_data()$$), 'export famiglia senza PIN rifiutato');
select public.unlock_parent_area('4321');
select public.export_family_data() as fam_data \gset
select public.t_assert(jsonb_array_length(:'fam_data'::jsonb -> 'members') = 3, 'export famiglia: tutti i membri');
select public.t_assert(position('code_hash' in :'fam_data') = 0, 'export famiglia: niente impronte dei codici invito');
select public.t_assert(jsonb_array_length(:'fam_data'::jsonb -> 'budgets') = 1, 'export famiglia: anche il budget');

-- ===== Eliminazioni =====
select set_config('request.jwt.claim.sub', :'sofia', false);
select set_config('request.jwt.claims', '{}', false);
select public.t_assert(public.t_fails($$select public.delete_my_account('si')$$), 'serve scrivere ELIMINA');
select set_config('request.jwt.claim.sub', :'papa1', false);
select public.lock_parent_area();
select public.t_assert(public.t_fails($$select public.delete_family('Casa Rossi')$$), 'eliminare la famiglia richiede il PIN');
select set_config('request.jwt.claim.sub', :'sofia', false);
select public.delete_my_account('elimina');
reset role;
select public.t_assert(not exists (select 1 from auth.users where id = :'sofia'), 'account di Sofia eliminato');
select public.t_assert(not exists (select 1 from members where user_id = :'sofia'), 'Sofia tolta dalla famiglia');
select public.t_assert(not exists (select 1 from reimbursements r where r.debtor_id = :'m_sofia' or r.creditor_id = :'m_sofia'), 'via i dati di Sofia');
set role authenticated;
-- La mamma (fondatrice) esce: il ruolo passa al papà
select set_config('request.jwt.claim.sub', :'mamma1', false);
select set_config('request.jwt.claims', '{"aal":"aal2"}', false);
select public.unlock_parent_area('4321');
select public.delete_my_account('ELIMINA');
reset role;
select public.t_assert((select is_admin from members where user_id = :'papa1'), 'il ruolo di fondatore passa all''altro genitore');
select public.t_assert((select count(*) from families where name = 'Casa Rossi') = 1, 'la famiglia resta');
set role authenticated;
select set_config('request.jwt.claim.sub', :'papa1', false);
select set_config('request.jwt.claims', '{}', false);
select public.unlock_parent_area('2468');
select public.t_assert(public.t_fails($$select public.delete_family('Casa Bianchi')$$), 'nome famiglia sbagliato: niente eliminazione');
select public.delete_family(' casa rossi ');
reset role;
select public.t_assert(not exists (select 1 from families where name = 'Casa Rossi'), 'famiglia eliminata');
select public.t_assert(not exists (select 1 from auth.users where id = :'papa1'), 'account di chi elimina cancellato');
select public.t_assert(exists (select 1 from families where name = 'Casa Bianchi'), 'l''altra famiglia non è toccata');
\echo TUTTI I TEST FASE 4 SUPERATI
