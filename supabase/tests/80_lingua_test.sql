-- Test lingua e paese. Parte dallo stato dei test precedenti (famiglia di Anna con Leo).
\set ON_ERROR_STOP 1
\set QUIET 1
\set mamma2 '00000000-0000-0000-0000-0000000000b1'
\set leo    '00000000-0000-0000-0000-0000000000b2'

reset role;
select id as m_leo from members where user_id = :'leo' \gset
select family_id as fam from members where user_id = :'leo' \gset
select public.t_assert((select country = 'IT' and currency = 'EUR' and timezone = 'Europe/Rome' from families where id = :'fam'), 'di partenza: Italia, euro, ora italiana');
select public.t_assert((select language from members where id = :'m_leo') = 'it', 'di partenza: italiano');

set role authenticated;
select set_config('request.jwt.claim.sub', :'leo', false);
select public.t_assert(public.t_fails($$select public.set_family_country('AR')$$), 'un ragazzo non cambia il paese');
select public.t_assert(public.t_fails($$select public.set_my_language('fr')$$), 'lingua inesistente rifiutata');
select public.set_my_language('es');
reset role;
select public.t_assert((select language from members where id = :'m_leo') = 'es', 'Leo passa allo spagnolo');
select public.t_assert((select count(*) from members where family_id = :'fam' and language = 'es') = 1, 'solo la sua lingua cambia');

set role authenticated;
select set_config('request.jwt.claim.sub', :'mamma2', false);
select public.t_assert(public.t_fails($$select public.set_family_country('ES')$$), 'paese non previsto rifiutato');
select public.set_family_country('AR');
reset role;
select public.t_assert((select country = 'AR' and currency = 'ARS' and timezone = 'America/Argentina/Buenos_Aires' from families where id = :'fam'), 'Argentina: pesos e ora di Buenos Aires');
select public.t_assert(exists(select 1 from audit_log where action = 'paese_cambiato'), 'il cambio di paese finisce nel registro');

-- Importi in pesos: i tetti sono più alti
set role authenticated;
select set_config('request.jwt.claim.sub', :'mamma2', false);
insert into paperwork (title, kind, amount_cents) values ('Cuota del viaje', 'pagamento', 15000000);
select public.t_assert((select count(*) from paperwork where title = 'Cuota del viaje') = 1, 'una quota da 150.000 pesos passa');
reset role;

-- Promemoria all'ora della famiglia, nella lingua di ciascuno
update notification_settings set morning = true, evening = true where member_id = :'m_leo';
update families set sections = array['scuola','spesa'] where id = :'fam';
delete from private.push_log;
select ((date_trunc('day', now() at time zone 'America/Argentina/Buenos_Aires') + interval '19 hours 10 minutes') at time zone 'America/Argentina/Buenos_Aires') as ar_sera \gset
select ((date_trunc('day', now() at time zone 'Europe/Rome') + interval '19 hours 10 minutes') at time zone 'Europe/Rome') as it_sera \gset
\set tok 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
set role service_role;
select public.t_assert(jsonb_array_length(public.push_batch(:'tok', 'sera', :'it_sera')) = 0, 'alle 19 italiane la famiglia argentina non riceve niente');
select public.push_batch(:'tok', 'sera', :'ar_sera') as batch \gset
select public.t_assert(position('Mañana tenés' in :'batch') > 0, 'alle 19 di Buenos Aires Leo riceve il promemoria in spagnolo');
select public.t_assert(position('Domani hai' in :'batch') > 0, 'la mamma lo riceve in italiano');
reset role;

\echo 'TUTTI I TEST LINGUA SUPERATI'
