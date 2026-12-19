import { useEffect, useState } from 'react'
import { Bell } from 'lucide-react'
import { supabase, errorText } from '../lib/supabase'
import { useFamily } from '../lib/family'
import { Card, ErrorNote } from './ui'
import { tr } from '../lib/i18n'

const FN_URL = `${import.meta.env.VITE_SUPABASE_URL as string}/functions/v1/promemoria`

function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4)
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent)
const isInstalled = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

type PhoneState = 'controllo' | 'attivo' | 'spento' | 'bloccato' | 'non_supportato' | 'iphone_da_installare'

/** Promemoria: al massimo 2 al giorno (mattina e sera), testo neutro, mai rimproveri. */
export function PromemoriaCard() {
  const { me, family } = useFamily()
  const [morning, setMorning] = useState(true)
  const [evening, setEvening] = useState(true)
  const [phone, setPhone] = useState<PhoneState>('controllo')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    supabase.from('notification_settings').select('morning, evening').eq('member_id', me.id).maybeSingle()
      .then(({ data }) => { if (data) { setMorning(data.morning); setEvening(data.evening) } })
    ;(async () => {
      if (isIos() && !isInstalled()) return setPhone('iphone_da_installare')
      if (!supported()) return setPhone('non_supportato')
      if (Notification.permission === 'denied') return setPhone('bloccato')
      const reg = await navigator.serviceWorker.getRegistration()
      const sub = await reg?.pushManager.getSubscription()
      setPhone(sub && Notification.permission === 'granted' ? 'attivo' : 'spento')
    })().catch(() => setPhone('spento'))
  }, [me.id])

  async function saveSlot(next: { morning: boolean; evening: boolean }) {
    setMorning(next.morning); setEvening(next.evening); setErr(null)
    const { error } = await supabase.from('notification_settings')
      .upsert({ member_id: me.id, family_id: family.id, ...next, updated_at: new Date().toISOString() })
    if (error) setErr(errorText(error))
  }

  async function turnOn() {
    setBusy(true); setErr(null); setMsg(null)
    try {
      const perm = await Notification.requestPermission()
      if (perm !== 'granted') { setPhone(perm === 'denied' ? 'bloccato' : 'spento'); return }
      const { data: key, error: kErr } = await supabase.rpc('push_public_key')
      if (kErr || !key) throw kErr ?? new Error(tr('Promemoria non ancora pronti: riprova tra poco.'))
      const reg = await navigator.serviceWorker.ready
      const sub = (await reg.pushManager.getSubscription())
        ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key as string) })
      const j = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } }
      const { error } = await supabase.rpc('save_push_subscription', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth })
      if (error) throw error
      setPhone('attivo'); setMsg(tr('Fatto! Questo telefono riceverà i promemoria.'))
    } catch (e) { setErr(errorText(e)) } finally { setBusy(false) }
  }

  async function turnOff() {
    setBusy(true); setErr(null); setMsg(null)
    try {
      const reg = await navigator.serviceWorker.getRegistration()
      const sub = await reg?.pushManager.getSubscription()
      if (sub) {
        await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
        await sub.unsubscribe()
      }
      setPhone('spento'); setMsg(tr('Promemoria spenti su questo telefono.'))
    } catch (e) { setErr(errorText(e)) } finally { setBusy(false) }
  }

  async function sendTest() {
    setBusy(true); setErr(null); setMsg(null)
    try {
      const { data } = await supabase.auth.getSession()
      const token = data.session?.access_token
      if (!token) throw new Error(tr('Accedi di nuovo e riprova.'))
      const r = await fetch(FN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string },
        body: JSON.stringify({ test: true }),
      })
      if (!r.ok) throw new Error(tr('Prova non riuscita. Riprova tra qualche minuto.'))
      setMsg(tr('Prova inviata: dovrebbe arrivare entro qualche secondo.'))
    } catch (e) { setErr(errorText(e)) } finally { setBusy(false) }
  }

  return (
    <Card title={tr('Promemoria')} icon={<Bell size={20} />}>
      <p className="muted">{tr('Al massimo due al giorno, con frasi neutre tipo «Domani hai una scadenza». Sulla schermata di blocco non compare mai di cosa si tratta.')}</p>
      <label className="check"><input type="checkbox" checked={morning} onChange={(e) => saveSlot({ morning: e.target.checked, evening })} /> {tr('Mattina alle 7:30: cosa c\'è oggi')}</label>
      <label className="check"><input type="checkbox" checked={evening} onChange={(e) => saveSlot({ morning, evening: e.target.checked })} /> {tr('Sera alle 19:00: scadenze di domani')}</label>

      <div className="sec-block">
        {phone === 'controllo' && <p className="muted">{tr('Controllo questo telefono…')}</p>}
        {phone === 'attivo' && (
          <>
            <p><strong>{tr('Su questo telefono i promemoria sono attivi.')}</strong></p>
            <div className="actions">
              <button className="btn" disabled={busy} onClick={sendTest}>{tr('Manda una prova')}</button>
              <button className="btn ghost" disabled={busy} onClick={turnOff}>{tr('Spegni su questo telefono')}</button>
            </div>
          </>
        )}
        {phone === 'spento' && (
          <>
            <p className="muted">{tr('Su questo telefono i promemoria sono spenti. Premi il pulsante e poi «Consenti» quando il telefono lo chiede.')}</p>
            <button className="btn primary" disabled={busy} onClick={turnOn}>{busy ? tr('Un attimo…') : tr('Attiva su questo telefono')}</button>
          </>
        )}
        {phone === 'bloccato' && <p className="muted">{tr('Hai bloccato le notifiche per Accordia. Per riattivarle: impostazioni del telefono → Notifiche → Accordia (o le impostazioni del sito nel browser) → Consenti. Poi torna qui.')}</p>}
        {phone === 'iphone_da_installare' && <p className="muted">{tr('Su iPhone i promemoria arrivano solo se Accordia è sulla schermata Home: in Safari tocca il quadrato con la freccia in su → «Aggiungi alla schermata Home», poi apri Accordia da lì e torna qui.')}</p>}
        {phone === 'non_supportato' && <p className="muted">{tr('Questo browser non riceve promemoria. Prova con Chrome su Android, oppure su iPhone dopo aver aggiunto Accordia alla schermata Home.')}</p>}
      </div>
      {msg && <p className="note">{msg}</p>}
      <ErrorNote text={err} />
    </Card>
  )
}
