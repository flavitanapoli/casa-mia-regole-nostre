// Funzione server "promemoria": invia le notifiche push.
// - Chiamata dal cron del database (intestazione x-cron-token) con {"slot":"mattina"|"sera"} o {"init":true}.
// - Chiamata dall'app con il token dell'utente e {"test":true}: manda una prova solo ai suoi telefoni.
// I testi sono neutri e senza dettagli: li prepara il database (public.push_batch).
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const url = Deno.env.get('SUPABASE_URL')!
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const admin = createClient(url, serviceKey, { auth: { persistSession: false } })

const cors = {
  'Access-Control-Allow-Origin': 'https://accordia-peach.vercel.app',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

// Il gettone del cron sta nel Vault; lo può leggere solo la chiave di servizio.
async function cronToken(): Promise<string | null> {
  const { data, error } = await admin.rpc('push_service_token')
  if (error) throw error
  return (data as string | null) ?? null
}

async function keys(token: string) {
  let { data, error } = await admin.rpc('push_keys', { p_token: token })
  if (error) throw error
  if (!data?.public) {
    const k = webpush.generateVAPIDKeys()
    const r = await admin.rpc('push_set_keys', { p_token: token, p_public: k.publicKey, p_private: k.privateKey })
    if (r.error) throw r.error
    ;({ data } = await admin.rpc('push_keys', { p_token: token }))
  }
  return data as { public: string; private: string }
}

type Msg = { endpoint: string; p256dh: string; auth: string; body: string }

async function send(token: string, msgs: Msg[]) {
  const k = await keys(token)
  webpush.setVapidDetails('https://accordia-peach.vercel.app', k.public, k.private)
  let sent = 0, dropped = 0
  for (const m of msgs) {
    try {
      await webpush.sendNotification(
        { endpoint: m.endpoint, keys: { p256dh: m.p256dh, auth: m.auth } },
        JSON.stringify({ title: 'Accordia', body: m.body }),
        { TTL: 60 * 60 * 6, urgency: 'normal' },
      )
      sent++
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode
      if (code === 404 || code === 410) { await admin.rpc('push_drop', { p_token: token, p_endpoint: m.endpoint }); dropped++ }
    }
  }
  return { sent, dropped }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'metodo non permesso' }, 405)
  try {
    const token = await cronToken()
    if (!token) return json({ error: 'non configurato' }, 500)
    const body = await req.json().catch(() => ({})) as { slot?: string; init?: boolean; test?: boolean }

    // Prova dall'app: serve l'utente collegato
    if (body.test) {
      const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
      const { data: u, error } = await admin.auth.getUser(jwt)
      if (error || !u.user) return json({ error: 'accesso richiesto' }, 401)
      const { data: msgs, error: e2 } = await admin.rpc('push_test_targets', { p_token: token, p_user: u.user.id })
      if (e2) throw e2
      return json(await send(token, (msgs ?? []) as Msg[]))
    }

    // Dal cron: gettone obbligatorio
    if (req.headers.get('x-cron-token') !== token) return json({ error: 'non autorizzato' }, 401)
    if (body.init) { await keys(token); return json({ ok: true }) }
    if (body.slot !== 'mattina' && body.slot !== 'sera') return json({ error: 'fascia non valida' }, 400)
    const { data: msgs, error } = await admin.rpc('push_batch', { p_token: token, p_slot: body.slot })
    if (error) throw error
    return json(await send(token, (msgs ?? []) as Msg[]))
  } catch (e) {
    console.error(e)
    return json({ error: 'errore interno' }, 500)
  }
})
