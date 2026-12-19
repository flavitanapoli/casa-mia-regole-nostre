-- Test fase 5: promemoria. Parte dallo stato dei test precedenti (resta la famiglia di Anna).
\set ON_ERROR_STOP 1
\set QUIET 1
\set mamma2 '00000000-0000-0000-0000-0000000000b1'
\set leo    '00000000-0000-0000-0000-0000000000b2'
\set tok    'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'

reset role;
select vault.create_secret(:'tok', 'accordia_cron_token');
insert into auth.users (id, email) values (:'leo', 'leo@test');
set role authenticated;
select set_config('request.jwt.claim.sub', :'mamma2', false);
select set_config('request.jwt.claims', '{}', false);
select public.unlock_parent_area('5555');
select (public.create_invite('teen','Leo',72))->>'code' as code_leo \gset
select set_config('request.jwt.claim.sub', :'leo', false);
select public.accept_invite(:'code_leo', 'Leo', extract(year from now())::int - 15, true) is not null as ok \gset
reset role;
select id as m_leo from members where user_id = :'leo' \gset
select id as m_anna from members where user_id = :'mamma2' \gset
update families set sections = array_append(sections, 'scuola') where id = (select family_id from members where user_id = :'mamma2');
set role authenticated;

-- Iscrizioni
select set_config('request.jwt.claim.sub', :'leo', false);
select public.save_push_subscription('https://push.example/leo1', 'k1', 'a1');
select public.t_assert(public.t_fails($$insert into push_subscriptions (family_id, member_id, endpoint, p256dh, auth) select family_id, id, 'https://x/y', 'k', 'a' from members limit 1$$), 'iscrizioni solo tramite la funzione');
select public.t_assert(public.t_fails($$select public.save_push_subscription('http://insicuro', 'k', 'a')$$), 'solo indirizzi https');
select set_config('request.jwt.claim.sub', :'mamma2', false);
select public.save_push_subscription('https://push.example/anna1', 'k2', 'a2');
select public.t_assert((select count(*) from push_subscriptions) = 1, 'ognuno vede solo i suoi telefoni');
-- stesso browser passato a un altro utente
select public.save_push_subscription('https://push.example/leo1', 'k3', 'a3');
select public.t_assert((select count(*) from push_subscriptions) = 2, 'il browser passa a chi lo usa ora');
select set_config('request.jwt.claim.sub', :'leo', false);
select public.save_push_subscription('https://push.example/leo2', 'k1', 'a1');
select public.t_assert(public.t_fails($$select public.push_batch('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'sera')$$), 'un utente non può chiamare l''invio');
select public.t_assert(public.t_fails(format($$select private.reminder_count(%L, 'sera', current_date)$$, :'m_anna')), 'un utente non conta le cose degli altri');

-- Contenuti: Leo ha una verifica domani, Anna una firma domani
select set_config('request.jwt.claim.sub', :'mamma2', false);
insert into agenda_items (title, kind, day, concerns_member_id) values ('Verifica segreta di Leo', 'verifica', (now() at time zone 'Europe/Rome')::date + 1, :'m_leo');
insert into paperwork (title, kind, due_on) values ('Firma gita', 'firma', (now() at time zone 'Europe/Rome')::date + 1);
insert into notification_settings (member_id, family_id, morning, evening) select :'m_anna', family_id, true, true from members where id = :'m_anna';

reset role;
select ((date_trunc('day', now() at time zone 'Europe/Rome') + interval '19 hours 10 minutes') at time zone 'Europe/Rome') as sera_now \gset
select ((date_trunc('day', now() at time zone 'Europe/Rome') + interval '7 hours 40 minutes') at time zone 'Europe/Rome') as mattina_now \gset
set role service_role;
select public.t_assert(public.t_fails($$select public.push_batch('sbagliato-sbagliato-sbagliato-sbagliato', 'sera')$$), 'gettone sbagliato rifiutato');
select public.push_batch(:'tok', 'sera', :'sera_now') as batch \gset
select public.t_assert(jsonb_array_length(:'batch'::jsonb) = 3, 'sera: un messaggio per ciascun telefono (Anna 2, Leo 1)');
select public.t_assert(position('segreta' in :'batch') = 0 and position('gita' in :'batch') = 0, 'nessun dettaglio nei messaggi');
select public.t_assert(position('Domani hai una scadenza.' in :'batch') > 0, 'testo neutro');
select public.t_assert(jsonb_array_length(public.push_batch(:'tok', 'sera', :'sera_now')) = 0, 'al massimo un invio per fascia al giorno');
select public.t_assert(jsonb_array_length(public.push_batch(:'tok', 'mattina', :'mattina_now')) = 0, 'mattina: niente da fare oggi, niente notifica');
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'leo', false);
insert into notification_settings (member_id, family_id, morning, evening) select :'m_leo', family_id, false, false from members where id = :'m_leo';
select public.t_assert(public.t_fails(format($$insert into notification_settings (member_id, family_id) select %L, family_id from members where id = %L$$, :'m_anna', :'m_anna')), 'non si cambiano le preferenze degli altri');
reset role;
delete from private.push_log;
set role service_role;
select public.t_assert(jsonb_array_length(public.push_batch(:'tok', 'sera', :'sera_now')) = 2, 'chi ha spento i promemoria non li riceve');
select public.push_set_keys(:'tok', 'PUB', 'PRIV');
select public.t_assert((public.push_keys(:'tok') ->> 'private') = 'PRIV', 'chiavi lette dal Vault');
reset role;
set role authenticated;
select public.t_assert(public.push_public_key() = 'PUB', 'la chiave pubblica la può leggere l''app');
select public.t_assert(public.t_fails($$select public.push_keys('x')$$), 'la chiave privata no');
select public.t_assert(public.t_fails($$select public.push_service_token()$$), 'il gettone del cron no');
reset role;
\echo TUTTI I TEST FASE 5 SUPERATI
