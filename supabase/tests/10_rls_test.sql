-- Test di sicurezza: due famiglie, genitori e adolescenti.
-- Ogni controllo fallito interrompe lo script con un errore.
\set ON_ERROR_STOP 1
\set QUIET 1

insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-0000000000a1', 'mamma1@test'),
 ('00000000-0000-0000-0000-0000000000a2', 'papa1@test'),
 ('00000000-0000-0000-0000-0000000000a3', 'sofia1@test'),
 ('00000000-0000-0000-0000-0000000000a4', 'marco1@test'),
 ('00000000-0000-0000-0000-0000000000a5', 'piccolo@test'),
 ('00000000-0000-0000-0000-0000000000b1', 'mamma2@test');

create or replace function public.t_assert(ok boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(ok, false) then raise exception 'TEST FALLITO: %', msg; end if; raise notice 'ok: %', msg; end $$;
grant execute on function public.t_assert(boolean, text) to authenticated, anon;

-- t_fails: vero se l'istruzione SQL genera un errore
create or replace function public.t_fails(stmt text) returns boolean language plpgsql as
$$ begin execute stmt; return false; exception when others then return true; end $$;
grant execute on function public.t_fails(text) to authenticated, anon;

-- t_rows: quante righe tocca un'istruzione
create or replace function public.t_rows(stmt text) returns int language plpgsql as
$$ declare n int; begin execute stmt; get diagnostics n = row_count; return n; end $$;
grant execute on function public.t_rows(text) to authenticated, anon;

\set mamma1 '00000000-0000-0000-0000-0000000000a1'
\set papa1  '00000000-0000-0000-0000-0000000000a2'
\set sofia  '00000000-0000-0000-0000-0000000000a3'
\set marco  '00000000-0000-0000-0000-0000000000a4'
\set piccolo '00000000-0000-0000-0000-0000000000a5'
\set mamma2 '00000000-0000-0000-0000-0000000000b1'

-- ===== Mamma 1 crea la famiglia e gli inviti =====
set role authenticated;
select set_config('request.jwt.claim.sub', :'mamma1', false);
select public.create_family('Casa Rossi', 'Giulia', '1234') is not null as f1 \gset
select public.t_assert(public.t_fails($$select public.create_invite('teen','Sofia',72)$$), 'invito senza PIN rifiutato');
select public.t_assert(not public.unlock_parent_area('9999'), 'PIN sbagliato rifiutato');
select public.t_assert(public.unlock_parent_area('1234'), 'PIN giusto sblocca');
select (public.create_invite('parent','Luca',72))->>'code' as code_papa \gset
select (public.create_invite('teen','Sofia',72))->>'code' as code_sofia \gset
select (public.create_invite('teen','Marco',72))->>'code' as code_marco \gset
select (public.create_invite('teen','Piccolo',72))->>'code' as code_piccolo \gset
select public.t_assert(public.t_fails($$select public.create_invite('admin','X',72)$$), 'ruolo invito non valido rifiutato');
select public.t_assert(public.t_fails($$select public.create_invite('teen','X',500)$$), 'invito troppo lungo rifiutato');

select public.t_assert((select count(*) from (select id, display_name from invites) x) = 4, 'genitore vede gli inviti');
select public.t_assert(public.t_fails($$select code_hash from invites$$), 'impronta dei codici illeggibile');
-- ===== Gli altri entrano =====
select set_config('request.jwt.claim.sub', :'papa1', false);
select public.accept_invite(:'code_papa') is not null as ok \gset
select set_config('request.jwt.claim.sub', :'sofia', false);
select public.accept_invite(lower(:'code_sofia'), 'Sofia', extract(year from now())::int - 16, true) is not null as ok \gset
select set_config('request.jwt.claim.sub', :'marco', false);
select public.t_assert(public.t_fails(format($$select public.accept_invite(%L,'Marco',%s,false)$$, :'code_marco', extract(year from now())::int - 14)), 'senza conferma 14 anni rifiutato');
select public.accept_invite(:'code_marco', 'Marco', extract(year from now())::int - 14, true) is not null as ok \gset
select set_config('request.jwt.claim.sub', :'piccolo', false);
select public.t_assert(public.t_fails(format($$select public.accept_invite(%L,'Piccolo',%s,true)$$, :'code_piccolo', extract(year from now())::int - 12)), 'under 14 rifiutato');
select public.t_assert(public.t_fails(format($$select public.accept_invite(%L,'Piccolo2',%s,true)$$, :'code_sofia', extract(year from now())::int - 16)), 'invito già usato rifiutato');
select public.t_assert(public.t_fails($$select public.accept_invite('ZZZZZZZZZZ')$$), 'codice inventato rifiutato');

-- ===== Mamma 2, altra famiglia =====
select set_config('request.jwt.claim.sub', :'mamma2', false);
select public.create_family('Casa Bianchi', 'Anna', '5555') is not null as ok \gset

-- id utili
reset role;
select id as m_sofia from members where user_id = :'sofia' \gset
select id as m_marco from members where user_id = :'marco' \gset
select family_id as fam1 from members where user_id = :'mamma1' \gset
set role authenticated;

-- ===== Mamma 1 inserisce dati =====
select set_config('request.jwt.claim.sub', :'mamma1', false);
insert into agenda_items (title, day) values ('Cena dai nonni', current_date);
insert into agenda_items (title, day, kind, concerns_member_id) values ('Verifica mate Sofia', current_date + 3, 'verifica', :'m_sofia');
insert into agenda_items (title, day, concerns_member_id) values ('Dentista Marco', current_date + 1, :'m_marco');
insert into paperwork (title, kind, concerns_member_id, due_on) values ('Gita Sofia', 'firma', :'m_sofia', current_date + 1);
insert into paperwork (title, kind, amount_cents, concerns_member_id) values ('Mensa Marco', 'pagamento', 4800, :'m_marco');
insert into shopping_items (name, department) values ('Latte', 'latte_uova');
insert into agreements (title, what) values ('Telefono fuori dalla camera di notte', 'Dalle 22:30');
insert into agreements (title, concerns_member_id) values ('Rientro sabato 22:30', :'m_marco');
select public.t_assert((select family_id from agenda_items limit 1) = :'fam1', 'family_id messo dal server');

-- PIN scade se lo blocco: accordi non modificabili
select public.lock_parent_area();
select public.t_assert(public.t_rows($$update agreements set what='modificato' where title like 'Telefono%'$$) = 0, 'accordo non modificabile senza PIN');
select public.unlock_parent_area('1234');
update agreements set what = 'Dalle 23:00' where title like 'Telefono%';
select public.t_assert((select version from agreements where title like 'Telefono%') = 2, 'versione accordo incrementata');
select public.t_assert((select count(*) from agreement_versions) = 1, 'storico versione salvato');

-- ===== Sofia, 16 anni =====
select set_config('request.jwt.claim.sub', :'sofia', false);
select public.t_assert((select count(*) from agenda_items) = 2, 'Sofia vede famiglia + le sue cose (2), non quelle di Marco');
select public.t_assert(not exists(select 1 from agenda_items where title like 'Dentista%'), 'Sofia non vede il dentista di Marco');
select public.t_assert((select count(*) from paperwork) = 1, 'Sofia vede solo la sua pratica');
select public.t_assert((select count(*) from agreements) = 1, 'Sofia non vede l''accordo di Marco');
select public.t_assert((select count(*) from invites) = 0, 'Sofia non vede gli inviti');
select public.t_assert((select count(*) from audit_log) = 0, 'Sofia non vede il registro');
select public.t_assert((select count(*) from members) = 4, 'Sofia vede i 4 membri della sua famiglia');
select public.t_assert(public.t_fails($$select * from private.parent_pins$$), 'PIN illeggibili');
select public.t_assert(public.t_fails(format($$insert into agenda_items (title, day, concerns_member_id) values ('x', current_date, %L)$$, :'m_marco')), 'Sofia non inserisce cose per Marco');
select public.t_assert(public.t_fails($$insert into agenda_items (title, day) values ('per tutti', current_date)$$), 'Sofia non inserisce cose di famiglia');
insert into agenda_items (title, day, kind, concerns_member_id) values ('Interrogazione storia', current_date + 2, 'verifica', :'m_sofia');
select public.t_assert(public.t_rows($$update agenda_items set done = true where title like 'Verifica mate%'$$) = 1, 'Sofia segna come fatta la sua verifica');
select public.t_assert(public.t_fails($$update agenda_items set title = 'cambiato' where title like 'Verifica mate%'$$), 'Sofia non riscrive cose inserite dai genitori');
select public.t_assert(public.t_rows($$update agenda_items set title = 'Interrogazione storia moderna' where title like 'Interrogazione%'$$) = 1, 'Sofia modifica le sue cose');
select public.t_assert(public.t_fails($$insert into agreements (title) values ('Niente coprifuoco')$$), 'Sofia non crea accordi');
select public.t_assert(public.t_rows($$update paperwork set done_at = now()$$) = 0, 'Sofia non segna pagamenti');
select public.t_assert(public.t_fails($$update members set role = 'parent'$$), 'Sofia non si promuove genitore');
select public.t_assert(public.t_fails($$select public.unlock_parent_area('1234')$$), 'Sofia non usa il PIN dei genitori');
select public.t_assert(public.t_fails(format($$select public.remove_member(%L)$$, :'m_marco')), 'Sofia non rimuove membri');
insert into shopping_items (name) values ('Shampoo');
reset role;
update families set sections = array_append(sections, 'parliamone');
set role authenticated;
insert into agreement_proposals (agreement_id, body) select id, 'Possiamo dire 23:30 nel weekend?' from agreements where title like 'Telefono%';
select public.t_assert((select respond_by > now() + interval '23 hours' from agreement_proposals limit 1), 'Parliamone: risposta entro 24 ore');
select public.t_assert(public.t_rows($$update agreement_proposals set status = 'accettata'$$) = 0, 'Sofia non accetta da sola la sua proposta');
select public.t_assert(public.t_fails(format($$insert into agreement_proposals (agreement_id, body) select id, 'x' from agreements where concerns_member_id = %L$$, :'m_marco')) or (select count(*) from agreement_proposals) = 1, 'Sofia non propone su accordi che non vede');

-- ===== Mamma 2 non vede niente della famiglia 1 =====
select set_config('request.jwt.claim.sub', :'mamma2', false);
select public.t_assert((select count(*) from agenda_items) = 0, 'altra famiglia: agenda invisibile');
select public.t_assert((select count(*) from paperwork) = 0, 'altra famiglia: pratiche invisibili');
select public.t_assert((select count(*) from shopping_items) = 0, 'altra famiglia: spesa invisibile');
select public.t_assert((select count(*) from agreements) = 0, 'altra famiglia: accordi invisibili');
select public.t_assert((select count(*) from agreement_proposals) = 0, 'altra famiglia: proposte invisibili');
select public.t_assert((select count(*) from members) = 1, 'altra famiglia: vede solo sé stessa');
select public.t_assert((select count(*) from families) = 1, 'altra famiglia: vede solo la sua famiglia');
select public.t_assert((select count(*) from audit_log where family_id = :'fam1') = 0, 'altra famiglia: registro invisibile');
select public.t_assert(public.t_rows($$delete from shopping_items$$) = 0, 'altra famiglia: non cancella la spesa altrui');
insert into shopping_items (name, family_id) values ('Tentativo', :'fam1');
reset role;
select public.t_assert((select family_id <> :'fam1' from shopping_items where name = 'Tentativo'), 'family_id falso ignorato: finisce nella propria famiglia');
set role authenticated;
select set_config('request.jwt.claim.sub', :'mamma2', false);
select public.unlock_parent_area('5555');
select public.t_assert(public.t_fails(format($$select public.remove_member(%L)$$, :'m_sofia')), 'altra famiglia: non rimuove membri altrui');

-- ===== Blocco PIN dopo 5 tentativi =====
select set_config('request.jwt.claim.sub', :'papa1', false);
select public.set_parent_pin('2468');
select public.unlock_parent_area('0000'), public.unlock_parent_area('0000'), public.unlock_parent_area('0000'), public.unlock_parent_area('0000'), public.unlock_parent_area('0000');
select public.t_assert(public.t_fails($$select public.unlock_parent_area('2468')$$), 'PIN bloccato dopo 5 errori, anche se giusto');
select set_config('request.jwt.claim.sub', :'mamma1', false);
select public.t_assert(not public.set_parent_pin('1111', '0000'), 'cambio PIN con PIN vecchio sbagliato rifiutato');
reset role;
select public.t_assert((select failed_attempts from private.parent_pins p join members m on m.id = p.member_id where m.user_id = :'mamma1') = 1, 'il tentativo sbagliato via cambio PIN viene contato');
set role authenticated;
select set_config('request.jwt.claim.sub', :'mamma1', false);

reset role;
update private.parent_pins set locked_until = null, failed_attempts = 0;
set role authenticated;
select set_config('request.jwt.claim.sub', :'papa1', false);
select public.unlock_parent_area('2468');
select public.t_assert(public.t_fails(format($$select public.remove_member(%L)$$, (select id from members where user_id = '00000000-0000-0000-0000-0000000000a1'))), 'il secondo genitore non rimuove chi ha creato la famiglia');

-- ===== Mamma rimuove Marco =====
select set_config('request.jwt.claim.sub', :'mamma1', false);
select public.unlock_parent_area('1234');
select public.remove_member(:'m_marco');
select public.t_assert((select count(*) from members) = 3, 'Marco rimosso');
select public.t_assert(not exists(select 1 from agenda_items where title like 'Dentista%'), 'cose di Marco rimosse con lui');
select public.t_assert((select count(*) from audit_log where action = 'membro_rimosso') = 1, 'rimozione nel registro');
select public.t_assert((select count(*) from audit_log where action = 'invito_accettato') = 3, 'inviti accettati nel registro');

-- ===== Anonimo =====
reset role;
set role anon;
select set_config('request.jwt.claim.sub', '', false);
select public.t_assert(public.t_fails($$select * from families$$), 'anonimo: niente accesso');
select public.t_assert(public.t_fails($$select public.create_family('x','y','1234')$$), 'anonimo: non crea famiglie');
reset role;
\echo TUTTI I TEST SUPERATI
