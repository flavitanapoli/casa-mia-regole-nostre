import { LangSwitch } from '../components/LangSwitch'
import { useState } from 'react'
import { supabase, errorText } from '../lib/supabase'
import { ErrorNote } from '../components/ui'
import { APP_NAME, APP_SUBTITLE, APP_TAGLINE, APP_PROMISE } from '../config'
import { tr } from '../lib/i18n'

type Mode = 'login' | 'signup' | 'reset' | 'newpass'

export function passwordProblem(p: string): string | null {
  if (p.length < 10) return tr('Almeno 10 caratteri.')
  if (!/[a-z]/i.test(p) || !/\d/.test(p)) return tr('Usa lettere e almeno un numero.')
  return null
}

export function Auth({ initialMode = 'login', inviteCode }: { initialMode?: Mode; inviteCode?: string | null }) {
  const [mode, setMode] = useState<Mode>(inviteCode ? 'signup' : initialMode)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setErr(null); setInfo(null)
    if ((mode === 'signup' || mode === 'newpass')) {
      const p = passwordProblem(password)
      if (p) return setErr(p)
    }
    setBusy(true)
    try {
      const redirect = window.location.origin + (inviteCode ? `/?invito=${encodeURIComponent(inviteCode)}` : '/')
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw error
      } else if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: redirect } })
        if (error) throw error
        // Con la conferma email spenta (periodo di prova) si entra subito: niente messaggio.
        if (!data.session) setInfo(tr('Ti abbiamo mandato una email: apri il link per confermare l’account, poi torna qui.'))
      } else if (mode === 'reset') {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + '/' })
        if (error) throw error
        setInfo(tr('Se l’email è registrata, riceverai un link per scegliere una nuova password.'))
      } else {
        const { error } = await supabase.auth.updateUser({ password })
        if (error) throw error
        setInfo(tr('Password aggiornata.'))
        window.location.replace('/')
      }
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const titles: Record<Mode, string> = {
    login: tr('Accedi'), signup: tr('Crea il tuo account'), reset: tr('Password dimenticata'), newpass: tr('Nuova password'),
  }

  return (
    <div className="auth">
      <LangSwitch />
      <div className="brand">
        <img src="/icon.svg" alt="" width={56} height={56} />
        <h1>{APP_NAME}</h1>
        <p className="subtitle">{APP_SUBTITLE}</p>
        <p>{APP_TAGLINE}</p>
        <img className="brand-art" src="/illustrazioni/benvenuto.webp" alt="" width={720} height={535} />
        <p className="promise">{APP_PROMISE}</p>
      </div>
      <form className="card form" onSubmit={submit}>
        <h2>{titles[mode]}</h2>
        {inviteCode && mode === 'signup' && (
          <p className="muted">{tr('Sei stato invitato in una famiglia. Crea il tuo account personale con email e password: poi entri direttamente nella famiglia.')}</p>
        )}
        {mode !== 'newpass' && (
          <label>{tr('Email')}
            <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
        )}
        {mode !== 'reset' && (
          <label>{tr('Password')}
            <input type="password" required minLength={mode === 'login' ? 1 : 10}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password} onChange={(e) => setPassword(e.target.value)} />
            {(mode === 'signup' || mode === 'newpass') && <small className="muted">{tr('Almeno 10 caratteri, con lettere e numeri. Solo tua: non usare quella di un altro familiare.')}</small>}
          </label>
        )}
        <ErrorNote text={err} />
        {info && <p className="info" role="status">{info}</p>}
        <button className="btn primary" disabled={busy}>{busy ? tr('Un attimo…') : titles[mode]}</button>
        <div className="auth-links">
          {mode !== 'login' && mode !== 'newpass' && <button type="button" className="link" onClick={() => setMode('login')}>{tr('Ho già un account')}</button>}
          {mode === 'login' && <button type="button" className="link" onClick={() => setMode('signup')}>{tr('Crea un account')}</button>}
          {/* Periodo di prova senza servizio email proprio: il recupero via email non arriva ai tester.
              Quando ci sarà l'SMTP, rimettere: <button className="link" onClick={() => setMode('reset')}>Password dimenticata?</button> */}
          {mode === 'login' && <p className="muted small">{tr('Hai dimenticato la password? Scrivi a Flavia.')}</p>}
        </div>
      </form>
      <p className="privacy-note">{tr('Niente pubblicità, niente vendita di dati, niente posizione. I dati della tua famiglia li vede solo la tua famiglia.')}</p>
    </div>
  )
}
