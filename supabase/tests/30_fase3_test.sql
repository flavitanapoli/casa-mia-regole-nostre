-- Test fase 3: Riordino lampo e Soldi. Parte dallo stato lasciato dai test precedenti
-- (famiglia 1: Giulia e Luca genitori, Sofia; famiglia 2: Anna).
\set ON_ERROR_STOP 1
\set QUIET 1
\set mamma1 '00000000-0000-0000-0000-0000000000a1'
\set papa1  '00000000-0000-0000-0000-0000000000a2'
\set sofia  '00000000-0000-0000-0000-0000000000a3'
\set mamma2 '00000000-0000-0000-0000-0000000000b1'
\set ada    '00000000-0000-0000-0000-0000000000a7'

reset role;
insert into auth.users (id, email) values (:'ada', 'ada@test');
set role authenticated;
select set_config('request.jwt.claim.sub', :'mamma1', false);
select public.unlock_parent_area('1234');
select (public.create_invite('teen','Ada',72))->>'code' as code_ada \gset
select set_config('request.jwt.claim.sub', :'ada', false);
select public.accept_invite(:'code_ada', 'Ada', extract(year from now())::int - 17, true) is not null as ok \gset
reset role;
select id as m_sofia from members where user_id = :'sofia' \gset
select id as m_ada from members where user_id = :'ada' \gset
select id as m_mamma1 from members where user_id = :'mamma1' \gset
select id as m_anna from members where user_id = :'mamma2' \gset
set role authenticated;

-- ===== Riordino lampo =====
select set_config('request.jwt.claim.sub', :'sofia', false);
select public.t_assert(public.t_fails($$insert into tidy_tasks (title) values ('Camera')$$), 'ragazza non crea compiti del riordino');
select set_config('request.jwt.claim.sub', :'mamma1', false);
insert into tidy_tasks (title, frequency, rotation, rotation_start) values ('Cucina', 'giornaliera', array[:'m_sofia', :'m_ada']::uuid[], current_date);
select id as t_cuc from tidy_tasks where title = 'Cucina' \gset
select public.t_assert(public.t_fails(format($$insert into tidy_tasks (title, rotation) values ('X', array[%L]::uuid[])$$, :'m_anna')), 'riordino: estranei in rotazione rifiutati');
select public.t_assert(public.t_fails(format($$insert into tidy_runs (task_id) values (%L)$$, :'t_cuc')), 'il genitore non corre al posto dei ragazzi');

select set_config('request.jwt.claim.sub', :'ada', false);
select public.t_assert(public.t_fails(format($$insert into tidy_runs (task_id) values (%L)$$, :'t_cuc')), 'oggi non è il turno di Ada');
select set_config('request.jwt.claim.sub', :'sofia', false);
insert into tidy_runs (task_id, member_id, status, seconds) values (:'t_cuc', :'m_ada', 'confermato', 3);
select public.t_assert((select status = 'in_corso' and member_id = :'m_sofia' and seconds is null from tidy_runs), 'partenza: tempo e stato li decide il server');
select public.t_assert(public.t_fails(format($$insert into tidy_runs (task_id) values (%L)$$, :'t_cuc')), 'un solo timer alla volta');
select public.t_assert(public.t_fails($$update tidy_runs set status = 'confermato'$$), 'Sofia non si conferma da sola');
select public.t_assert(public.t_fails($$update tidy_runs set seconds = 5$$), 'Sofia non scrive il suo tempo');
reset role;
set session_replication_role = replica; update tidy_runs set started_at = now() - interval '4 minutes 12 seconds'; set session_replication_role = origin;
set role authenticated;
select set_config('request.jwt.claim.sub', :'sofia', false);
update tidy_runs set status = 'in_attesa', seconds = 2;
select public.t_assert((select seconds between 251 and 253 and status = 'in_attesa' from tidy_runs), 'il tempo lo misura il server (4:12)');
select set_config('request.jwt.claim.sub', :'ada', false);
select public.t_assert(public.t_rows($$update tidy_runs set status = 'confermato'$$) = 0, 'Ada non conferma il tempo di Sofia');
select set_config('request.jwt.claim.sub', :'mamma2', false);
select public.t_assert(public.t_rows($$update tidy_runs set status = 'confermato'$$) = 0 and (select count(*) from tidy_runs) = 0, 'altra famiglia non vede né conferma');
select set_config('request.jwt.claim.sub', :'papa1', false);
update tidy_runs set status = 'confermato';
select public.t_assert((select status = 'confermato' and decided_by is not null from tidy_runs), 'il papà conferma');
select public.t_assert(public.t_fails($$update tidy_runs set status = 'respinto'$$), 'una conferma non si ribalta');

-- ===== Paghetta =====
select set_config('request.jwt.claim.sub', :'mamma1', false);
select public.lock_parent_area();
select public.t_assert(public.t_fails(format($$insert into allowances (member_id, amount_cents) values (%L, 1000)$$, :'m_sofia')), 'paghetta senza PIN rifiutata');
select public.unlock_parent_area('1234');
insert into allowances (member_id, amount_cents, frequency) values (:'m_sofia', 1000, 'settimanale');
insert into allowance_payments (member_id, amount_cents) values (:'m_sofia', 1000);
select public.t_assert((select count(*) from audit_log where action = 'paghetta_impostata') = 1, 'paghetta nel registro');
select set_config('request.jwt.claim.sub', :'sofia', false);
select public.t_assert((select count(*) from allowances) = 1 and (select count(*) from allowance_payments) = 1, 'Sofia vede la sua paghetta');
select public.t_assert(public.t_rows($$update allowances set amount_cents = 99999$$) = 0, 'Sofia non si alza la paghetta');
select public.t_assert(public.t_fails(format($$insert into allowance_payments (member_id, amount_cents) values (%L, 5000)$$, :'m_sofia')), 'Sofia non si segna paghette');
select set_config('request.jwt.claim.sub', :'ada', false);
select public.t_assert((select count(*) from allowances) + (select count(*) from allowance_payments) = 0, 'Ada non vede la paghetta di Sofia');

-- ===== Lavoretti =====
reset role;
update families set sections = array_append(sections, 'lavoretti');
set role authenticated;
select set_config('request.jwt.claim.sub', :'ada', false);
insert into extra_jobs (member_id, title, amount_cents, status) values (:'m_sofia', 'Lavare la macchina', 1500, 'pagato');
select public.t_assert((select member_id = :'m_ada' and status = 'proposto' from extra_jobs), 'Ada propone solo per sé, sempre "proposto"');
select public.t_assert(public.t_fails($$update extra_jobs set status = 'concordato'$$), 'Ada non si concorda da sola');
select public.t_assert(public.t_rows($$update extra_jobs set amount_cents = 2000$$) = 1, 'finché è proposto, Ada può cambiare la cifra');
select set_config('request.jwt.claim.sub', :'mamma1', false);
update extra_jobs set status = 'concordato';
select set_config('request.jwt.claim.sub', :'ada', false);
select public.t_assert(public.t_fails($$update extra_jobs set amount_cents = 5000$$), 'concordato: la cifra non si tocca più');
select public.t_assert(public.t_fails($$update extra_jobs set status = 'pagato'$$), 'Ada non si segna pagata');
update extra_jobs set status = 'fatto';
select set_config('request.jwt.claim.sub', :'sofia', false);
select public.t_assert((select count(*) from extra_jobs) = 0, 'Sofia non vede i lavoretti di Ada');
select set_config('request.jwt.claim.sub', :'mamma1', false);
update extra_jobs set status = 'pagato';

-- ===== Rimborsi =====
select set_config('request.jwt.claim.sub', :'sofia', false);
insert into reimbursements (debtor_id, creditor_id, title, amount_cents) values (:'m_mamma1', :'m_sofia', 'Pizza', 1200);
select public.t_assert(public.t_fails(format($$insert into reimbursements (debtor_id, creditor_id, title, amount_cents) values (%L, %L, 'x', 100)$$, :'m_ada', :'m_mamma1')), 'Sofia non scrive debiti tra altri');
select public.t_assert(public.t_fails(format($$insert into reimbursements (debtor_id, creditor_id, title, amount_cents) values (%L, %L, 'x', 100)$$, :'m_anna', :'m_sofia')), 'niente debiti con altre famiglie');
select public.t_assert(public.t_fails($$update reimbursements set amount_cents = 99000$$), 'la cifra del rimborso non si cambia');
select set_config('request.jwt.claim.sub', :'ada', false);
select public.t_assert((select count(*) from reimbursements) = 0, 'Ada non vede i rimborsi tra Sofia e la mamma');
select set_config('request.jwt.claim.sub', :'mamma1', false);
insert into reimbursements (debtor_id, creditor_id, title, amount_cents) values (:'m_sofia', :'m_ada', 'Cinema', 800);
select set_config('request.jwt.claim.sub', :'sofia', false);
select public.t_assert(public.t_fails($$update reimbursements set status = 'saldato' where title = 'Cinema'$$), 'il debitore non si segna saldato da solo');
select set_config('request.jwt.claim.sub', :'ada', false);
update reimbursements set status = 'saldato' where title = 'Cinema';
select public.t_assert(public.t_fails($$update reimbursements set status = 'aperto' where title = 'Cinema'$$), 'saldato resta saldato');

-- ===== Risparmio =====
select set_config('request.jwt.claim.sub', :'ada', false);
insert into savings_goals (member_id, title, target_cents, saved_cents) values (:'m_sofia', 'Cuffie', 6000, 1000);
select public.t_assert((select member_id from savings_goals) = :'m_ada', 'obiettivo sempre per sé');
update savings_goals set saved_cents = 6000;
select public.t_assert((select done_at is not null from savings_goals), 'obiettivo raggiunto segnato dal server');
select set_config('request.jwt.claim.sub', :'sofia', false);
select public.t_assert((select count(*) from savings_goals) = 0, 'Sofia non vede i risparmi di Ada');

-- ===== Budget =====
select set_config('request.jwt.claim.sub', :'mamma1', false);
select public.lock_parent_area();
select public.t_assert(public.t_fails($$insert into budgets (title, monthly_cents) values ('Spesa', 60000)$$), 'budget senza PIN rifiutato');
select public.unlock_parent_area('1234');
insert into budgets (title, monthly_cents) values ('Spesa', 60000);
select id as b_spesa from budgets \gset
select public.lock_parent_area();
insert into budget_expenses (budget_id, amount_cents) values (:'b_spesa', 4520);
select public.t_assert(public.t_rows($$update budgets set monthly_cents = 1$$) = 0, 'cambiare il budget richiede il PIN');
select set_config('request.jwt.claim.sub', :'sofia', false);
select public.t_assert((select count(*) from budgets) + (select count(*) from budget_expenses) = 0, 'i ragazzi non vedono il budget di famiglia');
select public.t_assert(public.t_fails(format($$insert into budget_expenses (budget_id, amount_cents) values (%L, 100)$$, :'b_spesa')), 'i ragazzi non scrivono spese');
select set_config('request.jwt.claim.sub', :'mamma2', false);
select public.t_assert(public.t_fails(format($$insert into budget_expenses (budget_id, amount_cents) values (%L, 100)$$, :'b_spesa')), 'altra famiglia non usa il nostro budget');

-- ===== Uscita =====
select set_config('request.jwt.claim.sub', :'mamma1', false);
select public.unlock_parent_area('1234');
select public.remove_member(:'m_ada');
select public.t_assert((select rotation from tidy_tasks) = array[:'m_sofia']::uuid[], 'chi esce sparisce dalla rotazione del riordino');
select public.t_assert((select count(*) from reimbursements) = 1, 'via i rimborsi di chi è uscito');
reset role;
\echo TUTTI I TEST FASE 3 SUPERATI
