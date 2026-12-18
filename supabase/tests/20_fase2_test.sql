-- Test fase 2: Scuola e Casa. Parte dallo stato lasciato da 10_rls_test.sql
-- (famiglia 1: Giulia, Luca genitori, Sofia 16 anni; famiglia 2: Anna).
\set ON_ERROR_STOP 1
\set QUIET 1
\set mamma1 '00000000-0000-0000-0000-0000000000a1'
\set papa1  '00000000-0000-0000-0000-0000000000a2'
\set sofia  '00000000-0000-0000-0000-0000000000a3'
\set mamma2 '00000000-0000-0000-0000-0000000000b1'
\set tom    '00000000-0000-0000-0000-0000000000a6'

reset role;
insert into auth.users (id, email) values (:'tom', 'tom@test');
set role authenticated;
select set_config('request.jwt.claim.sub', :'mamma1', false);
select public.unlock_parent_area('1234');
select (public.create_invite('teen','Tom',72))->>'code' as code_tom \gset
select set_config('request.jwt.claim.sub', :'tom', false);
select public.accept_invite(:'code_tom', 'Tom', extract(year from now())::int - 15, true) is not null as ok \gset

reset role;
select id as m_sofia from members where user_id = :'sofia' \gset
select id as m_tom from members where user_id = :'tom' \gset
select id as m_mamma1 from members where user_id = :'mamma1' \gset
select id as m_anna from members where user_id = :'mamma2' \gset
set role authenticated;

-- ===== Limite anti-abuso (correzione fase 1) =====
select set_config('request.jwt.claim.sub', :'sofia', false);
select public.t_assert(public.t_fails($$insert into shopping_items (name) select 'x' || g from generate_series(1, 70) g$$), 'più di 60 inserimenti al minuto bloccati');

-- ===== Scuola =====
insert into agenda_items (title, day, kind, subject, concerns_member_id) values ('Compasso', current_date + 1, 'materiale', 'Geometria', :'m_sofia');
insert into agenda_items (title, day, kind, subject, concerns_member_id) values ('Ripassare cap. 3', current_date, 'studio', 'Storia', :'m_sofia');
select public.t_assert(public.t_fails(format($$insert into agenda_items (title, day, kind, concerns_member_id) values ('x', current_date, 'voto', %L)$$, :'m_sofia')), 'nessun tipo "voto": i voti non si registrano');
select set_config('request.jwt.claim.sub', :'tom', false);
select public.t_assert((select count(*) from agenda_items where kind in ('materiale','studio')) = 0, 'Tom non vede la scuola di Sofia');
select set_config('request.jwt.claim.sub', :'mamma1', false);
insert into agenda_items (title, day, kind, subject, concerns_member_id) values ('Verifica inglese', current_date + 2, 'verifica', 'Inglese', :'m_sofia');
select set_config('request.jwt.claim.sub', :'sofia', false);
select public.t_assert(public.t_fails($$update agenda_items set subject = 'Arte' where title = 'Verifica inglese'$$), 'Sofia non riscrive la materia messa dalla mamma');
select public.t_assert(public.t_rows($$update agenda_items set done = true where title = 'Verifica inglese'$$) = 1, 'Sofia spunta la verifica');

-- ===== Responsabilità =====
select public.t_assert(public.t_fails($$insert into responsibilities (title) values ('Lavastoviglie')$$), 'ragazza non crea responsabilità');
select set_config('request.jwt.claim.sub', :'mamma1', false);
select public.t_assert(public.t_fails(format($$insert into responsibilities (title, rotation) values ('Cane', array[%L]::uuid[])$$, :'m_anna')), 'rotazione con estranei rifiutata');
select public.t_assert(public.t_fails(format($$insert into responsibilities (title, rotation) values ('Cane', array[%L,%L]::uuid[])$$, :'m_sofia', :'m_sofia')), 'doppioni in rotazione rifiutati');
insert into responsibilities (title, icon, frequency, rotation, rotation_start)
  values ('Lavastoviglie', 'piatti', 'giornaliera', array[:'m_sofia', :'m_tom']::uuid[], current_date);
select id as r_lav from responsibilities where title = 'Lavastoviglie' \gset
select public.t_assert(private.assignee(:'r_lav', current_date) = :'m_sofia', 'oggi tocca a Sofia');
select public.t_assert(private.assignee(:'r_lav', current_date + 1) = :'m_tom', 'domani tocca a Tom');
select public.t_assert(private.assignee(:'r_lav', current_date - 1) = :'m_tom', 'ieri toccava a Tom (anche prima dell''inizio)');
insert into responsibilities (title, frequency, rotation, rotation_start)
  values ('Bagno', 'settimanale', array[:'m_tom', :'m_sofia']::uuid[], current_date);
select id as r_bagno from responsibilities where title = 'Bagno' \gset
select public.t_assert(private.assignee(:'r_bagno', current_date + 7) = :'m_sofia', 'settimana prossima il bagno tocca a Sofia');

select set_config('request.jwt.claim.sub', :'tom', false);
select public.t_assert(public.t_fails(format($$insert into responsibility_done (responsibility_id, period_start) values (%L, current_date)$$, :'r_lav')), 'Tom non segna fatto il turno di Sofia');
select public.t_assert(public.t_fails(format($$insert into responsibility_done (responsibility_id, period_start) values (%L, current_date + 5)$$, :'r_bagno')), 'non si segna fatto in anticipo');
insert into responsibility_done (responsibility_id, period_start, member_id) values (:'r_bagno', current_date, :'m_sofia');
select public.t_assert((select member_id from responsibility_done where responsibility_id = :'r_bagno') = :'m_tom', 'il turno lo stabilisce il server, non il telefono');
select public.t_assert(public.t_fails($$update responsibility_done set member_id = null$$) or public.t_rows($$update responsibility_done set member_id = null$$) = 0, 'fatto non modificabile');
select set_config('request.jwt.claim.sub', :'sofia', false);
insert into responsibility_done (responsibility_id) values (:'r_lav');
select public.t_assert(public.t_rows($$delete from responsibility_done where responsibility_id in (select id from responsibilities where title = 'Bagno')$$) = 0, 'Sofia non annulla il fatto di Tom');
select set_config('request.jwt.claim.sub', :'mamma2', false);
select public.t_assert((select count(*) from responsibilities) = 0 and (select count(*) from responsibility_done) = 0, 'altra famiglia non vede le responsabilità');
select public.t_assert(public.t_fails(format($$insert into responsibility_done (responsibility_id) values (%L)$$, :'r_lav')), 'altra famiglia non segna fatto');

-- ===== Menu e cuori =====
select set_config('request.jwt.claim.sub', :'sofia', false);
insert into menu_entries (day, dish) values (current_date, 'Lasagne');
select id as e_las from menu_entries where dish = 'Lasagne' \gset
select public.t_assert(public.t_fails($$insert into menu_entries (day, dish) values (current_date, 'Pizza')$$), 'un solo piatto per pasto');
select set_config('request.jwt.claim.sub', :'tom', false);
select public.t_assert(public.t_rows($$update menu_entries set dish = 'Broccoli'$$) = 0, 'Tom non cambia il piatto di Sofia');
select public.t_assert(public.t_rows($$delete from menu_entries$$) = 0, 'Tom non cancella il piatto di Sofia');
insert into menu_likes (entry_id, member_id) values (:'e_las', :'m_sofia');
select public.t_assert((select member_id from menu_likes) = :'m_tom', 'il cuore è sempre di chi lo mette');
select public.t_assert(public.t_fails(format($$insert into menu_likes (entry_id) values (%L)$$, :'e_las')), 'un solo cuore a testa');
select set_config('request.jwt.claim.sub', :'sofia', false);
insert into menu_likes (entry_id) values (:'e_las');
select public.t_assert(public.t_rows($$delete from menu_likes$$) = 1, 'Sofia toglie solo il suo cuore');
select set_config('request.jwt.claim.sub', :'mamma2', false);
select public.t_assert(public.t_fails(format($$insert into menu_likes (entry_id) values (%L)$$, :'e_las')), 'altra famiglia non mette cuori');
select set_config('request.jwt.claim.sub', :'mamma1', false);
select public.t_assert(public.t_rows($$update menu_entries set notes = 'senza besciamella'$$) = 1, 'genitore modifica il menu');

-- ===== Serata a tema =====
select set_config('request.jwt.claim.sub', :'tom', false);
select public.t_assert(public.t_fails(format($$insert into theme_nights (night_on, organizer_member_id, theme) values (current_date + 3, %L, 'Messico')$$, :'m_sofia')), 'Tom non crea una serata a nome di Sofia');
insert into theme_nights (night_on, organizer_member_id, theme) values (current_date + 3, :'m_tom', 'Messico');
select public.t_assert(public.t_rows($$update theme_nights set film = 'Coco', budget_cents = 3000$$) = 1, 'chi organizza riempie la serata');
select public.t_assert(public.t_fails(format($$update theme_nights set organizer_member_id = %L$$, :'m_sofia')), 'chi organizza non passa il turno da solo');
select public.t_assert(public.t_fails($$insert into theme_votes (night_id, stars) select id, 5 from theme_nights$$), 'non si vota prima della serata');
select set_config('request.jwt.claim.sub', :'sofia', false);
select public.t_assert(public.t_rows($$update theme_nights set theme = 'Giappone'$$) = 0, 'Sofia non cambia la serata di Tom');
select public.t_assert(public.t_rows($$delete from theme_nights$$) = 0, 'ragazzi non cancellano serate');
select set_config('request.jwt.claim.sub', :'mamma1', false);
insert into theme_nights (night_on, organizer_member_id, theme, menu) values (current_date - 7, :'m_sofia', 'Anni 80', 'Pizza');
select id as n_80 from theme_nights where theme = 'Anni 80' \gset
select set_config('request.jwt.claim.sub', :'tom', false);
insert into theme_votes (night_id, member_id, stars) values (:'n_80', :'m_sofia', 4);
select public.t_assert((select member_id from theme_votes) = :'m_tom', 'il voto è di chi vota');
select public.t_assert(public.t_fails(format($$insert into theme_votes (night_id, stars) values (%L, 9)$$, :'n_80')), 'voto fuori scala rifiutato');
select set_config('request.jwt.claim.sub', :'sofia', false);
select public.t_assert(public.t_rows($$update theme_votes set stars = 1$$) = 0, 'Sofia non cambia il voto di Tom');
insert into theme_votes (night_id, stars) values (:'n_80', 5);
select set_config('request.jwt.claim.sub', :'mamma2', false);
select public.t_assert((select count(*) from theme_nights) + (select count(*) from theme_votes) + (select count(*) from menu_entries) = 0, 'altra famiglia non vede menu e serate');

-- ===== Uscita dalla famiglia =====
select set_config('request.jwt.claim.sub', :'tom', false);
insert into shopping_items (name) values ('Nachos');
select public.t_assert(public.t_fails($$update shopping_items set created_by = null where name = 'Nachos'$$), 'nessuno si toglie la firma da solo');
select set_config('request.jwt.claim.sub', :'mamma1', false);
select public.unlock_parent_area('1234');
select public.remove_member(:'m_tom');
select public.t_assert((select rotation from responsibilities where title = 'Lavastoviglie') = array[:'m_sofia']::uuid[], 'chi esce sparisce dalle rotazioni');
select public.t_assert((select organizer_member_id from theme_nights where theme = 'Messico') is null, 'la serata resta, senza organizzatore');
select public.t_assert((select count(*) from theme_votes) = 1, 'via i voti di chi è uscito');
select public.t_assert((select created_by from shopping_items where name = 'Nachos') is null, 'le cose scritte da chi è uscito restano, senza autore');
reset role;
\echo TUTTI I TEST FASE 2 SUPERATI
