import { useEffect, useState } from 'react'
import { ShieldCheck, Download, Trash2, LogOut, KeyRound } from 'lucide-react'
import { supabase, errorText } from '../lib/supabase'
import { useFamily } from '../lib/family'
import { Card, ErrorNote, Sheet } from './ui'
import { useParentArea } from './ParentArea'
import { passwordProblem } from '../screens/Auth'
import { tr } from '../lib/i18n'

/* ---------------- Verifica in due passaggi: schermata dopo l'accesso ---------------- */

/** Mostrata dopo l'accesso a chi ha attivato la verifica in due passaggi. */
export function MfaChallenge({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setErr(null)
    try {
      const { data, error } = await supabase.auth.mfa.listFactors()
      if (error) throw error
      const f = data.totp[0]
      if (!f) throw new Error(tr('Nessuna app di autenticazione collegata.'))
      const v = await supabase.auth.mfa.challengeAndVerify({ factorId: f.id, code: code.trim() })
      if (v.error) throw v.error
      onDone()
    } catch (e) {
      setErr(/invalid|expired/i.test(String((e as Error).message)) ? tr('Codice non valido o scaduto: usa quello che vedi adesso nell’app.') : errorText(e))
    } finally { setBusy(false) }
  }
  return (
    <div className="auth">
      <div className="card">
        <h2><ShieldCheck size={22} /> {tr('Codice di verifica')}</h2>
        <p className="muted">{tr('Apri l\'app di autenticazione sul telefono (per esempio Google Authenticator) e scrivi il codice di 6 cifre che vedi per Accordia.')}</p>
        <form className="form" onSubmit={submit}>
          <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} className="code-input" aria-label={tr('Codice di 6 cifre')}
            value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          <ErrorNote text={err} />
          <button className="btn primary" disabled={busy || code.length !== 6}>{busy ? tr('Controllo…') : tr('Conferma')}</button>
          <button type="button" className="link" onClick={() => supabase.auth.signOut()}>{tr('Esci')}</button>
        </form>
      </div>
    </div>
  )
}

/* ---------------- Sicurezza dell'account ---------------- */

export function SecurityCard() {
  const { isParent } = useFamily()
  return (
    <Card title={tr('Sicurezza')} icon={<ShieldCheck size={20} />}>
      {isParent && <TwoFactor />}
      <ChangePassword />
      <div className="actions">
        <button className="btn ghost" onClick={() => supabase.auth.signOut()}><LogOut size={16} /> {tr('Esci')}</button>
        <button className="btn ghost" onClick={async () => { if (window.confirm(tr('Uscire da tutti i telefoni e computer dove hai fatto l’accesso?'))) await supabase.auth.signOut({ scope: 'global' }) }}>{tr('Esci da tutti i dispositivi')}</button>
      </div>
    </Card>
  )
}

function TwoFactor() {
  const [active, setActive] = useState<boolean | null>(null)
  const [setup, setSetup] = useState<{ id: string; qr: string; secret: string } | null>(null)
  const [code, setCode] = useState('')
  const [err, setErr] = useState<string | null>(null)

  async function refresh() {
    const { data } = await supabase.auth.mfa.listFactors()
    setActive((data?.totp.length ?? 0) > 0)
  }
  useEffect(() => { void refresh() }, [])

  async function start() {
    setErr(null)
    // Tolgo eventuali tentativi lasciati a metà
    const { data: list } = await supabase.auth.mfa.listFactors()
    for (const f of list?.all ?? []) if (f.status !== 'verified') await supabase.auth.mfa.unenroll({ factorId: f.id })
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Accordia ${new Date().toISOString().slice(0, 10)}` })
    if (error) return setErr(errorText(error))
    setSetup({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret })
  }
  async function confirm(e: React.FormEvent) {
    e.preventDefault()
    if (!setup) return
    setErr(null)
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: setup.id, code: code.trim() })
    if (error) return setErr(tr('Codice non valido: controlla l’ora del telefono e usa il codice che vedi adesso.'))
    await supabase.rpc('note_mfa_change', { p_enabled: true })
    setSetup(null); setCode(''); void refresh()
  }
  async function disable() {
    if (!window.confirm(tr('Togliere la verifica in due passaggi? L’account sarà protetto solo dalla password.'))) return
    const { data } = await supabase.auth.mfa.listFactors()
    for (const f of data?.all ?? []) {
      const { error } = await supabase.auth.mfa.unenroll({ factorId: f.id })
      if (error) return setErr(errorText(error))
    }
    await supabase.rpc('note_mfa_change', { p_enabled: false })
    void refresh()
  }

  return (
    <div className="sec-block">
      <h3>{tr('Verifica in due passaggi')}</h3>
      {active ? (
        <>
          <p className="info small">{tr('Attiva. All\'accesso ti chiediamo anche il codice dell\'app di autenticazione.')}</p>
          <button className="btn small ghost" onClick={disable}>{tr('Disattiva')}</button>
        </>
      ) : setup ? (
        <form className="form" onSubmit={confirm}>
          <ol className="tips">
            <li>{tr('Installa sul telefono un\'app di autenticazione gratuita, per esempio')}{' '}<b>{tr('Google Authenticator')}</b> {tr('o')}{' '}<b>{tr('Microsoft Authenticator')}</b>.</li>
            <li>{tr('Nell\'app tocca')}{' '}<b>+</b> {tr('e inquadra questo codice. Se usi lo stesso telefono, scegli "inserisci chiave" e copia la chiave qui sotto.')}</li>
            <li>{tr('Scrivi qui il codice di 6 cifre che compare nell\'app.')}</li>
          </ol>
          <img src={setup.qr} alt={tr('Codice QR da inquadrare con l\'app di autenticazione')} className="qr" />
          <p className="small">{tr('Chiave:')}{' '}<code className="secret">{setup.secret}</code></p>
          <input inputMode="numeric" maxLength={6} className="code-input" aria-label={tr('Codice di 6 cifre')} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          <ErrorNote text={err} />
          <button className="btn primary" disabled={code.length !== 6}>{tr('Attiva')}</button>
        </form>
      ) : (
        <>
          <p className="muted small">{tr('Consigliata ai genitori: anche se qualcuno scopre la tua password, senza il tuo telefono non entra.')}</p>
          <button className="btn small primary" onClick={start} disabled={active === null}>{tr('Attiva')}</button>
        </>
      )}
      {!setup && <ErrorNote text={err} />}
    </div>
  )
}

function ChangePassword() {
  const [open, setOpen] = useState(false)
  const [pwd, setPwd] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  async function save(e: React.FormEvent) {
    e.preventDefault()
    setErr(null); setMsg(null)
    const p = passwordProblem(pwd)
    if (p) return setErr(p)
    const { error } = await supabase.auth.updateUser({ password: pwd })
    if (error) setErr(errorText(error)); else { setMsg(tr('Password cambiata.')); setPwd(''); setOpen(false) }
  }
  return (
    <div className="sec-block">
      <h3>{tr('Password')}</h3>
      {open ? (
        <form className="form" onSubmit={save}>
          <label>{tr('Nuova password')}<input type="password" autoComplete="new-password" value={pwd} onChange={(e) => setPwd(e.target.value)} /></label>
          <p className="muted small">{tr('Almeno 10 caratteri, con lettere e numeri.')}</p>
          <ErrorNote text={err} />
          <button className="btn small primary">{tr('Salva')}</button>
        </form>
      ) : <button className="btn small ghost" onClick={() => setOpen(true)}><KeyRound size={14} /> {tr('Cambia password')}</button>}
      {msg && <p className="info small" role="status">{msg}</p>}
    </div>
  )
}

/* ---------------- I tuoi dati ---------------- */

function download(name: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export function DataCard() {
  const { isParent, family, me } = useFamily()
  const { requireUnlock } = useParentArea()
  const [err, setErr] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<'account' | 'family' | null>(null)
  const stamp = new Date().toISOString().slice(0, 10)

  async function mine() {
    setErr(null)
    const { data, error } = await supabase.rpc('export_my_data')
    if (error) setErr(errorText(error)); else download(tr('accordia-i-miei-dati-{0}.json', stamp), data)
  }
  async function all() {
    setErr(null)
    if (!(await requireUnlock())) return
    const { data, error } = await supabase.rpc('export_family_data')
    if (error) setErr(errorText(error)); else download(tr('accordia-famiglia-{0}.json', stamp), data)
  }
  async function askDelete(what: 'account' | 'family') {
    if (isParent && !(await requireUnlock())) return
    setDeleting(what)
  }

  return (
    <Card title={tr('I tuoi dati')} icon={<Download size={20} />}>
      <p className="muted small">
        {tr('I dati della famiglia li vede solo la famiglia. Sono salvati in Europa (Francoforte). Niente pubblicità, niente vendita dei dati, niente posizione.')}
      </p>
      <div className="actions">
        <button className="btn small ghost" onClick={mine}><Download size={14} /> {tr('Scarica i miei dati')}</button>
        {isParent && <button className="btn small ghost" onClick={all}><Download size={14} /> {tr('Scarica i dati di tutta la famiglia')}</button>}
      </div>
      <h3 className="danger-title">{tr('Zona delicata')}</h3>
      <div className="actions">
        <button className="btn small danger" onClick={() => askDelete('account')}><Trash2 size={14} /> {tr('Elimina il mio account')}</button>
        {isParent && <button className="btn small danger" onClick={() => askDelete('family')}><Trash2 size={14} /> {tr('Elimina la famiglia')}</button>}
      </div>
      <ErrorNote text={err} />
      {deleting && <DeleteSheet what={deleting} familyName={family.name} isAdmin={me.is_admin} onClose={() => setDeleting(null)} />}
    </Card>
  )
}

function DeleteSheet({ what, familyName, isAdmin, onClose }: { what: 'account' | 'family'; familyName: string; isAdmin: boolean; onClose: () => void }) {
  const { isParent } = useFamily()
  const [text, setText] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const expected = what === 'account' ? tr('ELIMINA') : familyName
  const ok = what === 'account' ? text.trim().toUpperCase() === tr('ELIMINA') : text.trim().toLowerCase() === familyName.trim().toLowerCase()

  async function go(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setErr(null)
    const { error } = what === 'account'
      ? await supabase.rpc('delete_my_account', { p_confirm: text })
      : await supabase.rpc('delete_family', { p_family_name: text })
    setBusy(false)
    if (error) return setErr(errorText(error))
    await supabase.auth.signOut()
    window.location.replace('/')
  }

  return (
    <Sheet title={what === 'account' ? tr('Elimina il mio account') : tr('Elimina la famiglia')} onClose={onClose}>
      <form className="form" onSubmit={go}>
        {what === 'account' ? (
          <p>{tr('Il tuo account e le tue cose personali vengono cancellati per sempre.')}{' '}{isParent
            ? isAdmin ? tr('Se c’è un altro genitore, la famiglia passa a lui o lei. Se sei l’unico genitore, prima devi eliminare la famiglia.') : tr('La famiglia resta agli altri.')
            : tr('I tuoi genitori lo vedranno nel registro.')}</p>
        ) : (
          <p>{tr('Vengono cancellati')}{' '}<b>{tr('per sempre')}</b> {tr('tutti i dati della famiglia, gli account dei ragazzi e il tuo. Gli altri genitori restano con un account vuoto. Consiglio: prima scarica i dati.')}</p>
        )}
        <label>{tr('Per confermare scrivi')}{' '}<b>{expected}</b>
          <input value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
        </label>
        <ErrorNote text={err} />
        <button className="btn danger" disabled={!ok || busy}>{busy ? tr('Elimino…') : tr('Elimina per sempre')}</button>
        <button type="button" className="btn ghost" onClick={onClose}>{tr('Annulla')}</button>
      </form>
    </Sheet>
  )
}
