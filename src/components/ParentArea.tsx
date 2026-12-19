import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Lock } from 'lucide-react'
import { supabase, errorText } from '../lib/supabase'
import { ErrorNote, Sheet } from './ui'
import { tr } from '../lib/i18n'

interface ParentAreaApi {
  /** Chiede il PIN se serve. Risolve true quando l'area genitori è sbloccata (lato server). */
  requireUnlock: () => Promise<boolean>
  lock: () => Promise<void>
}

const Ctx = createContext<ParentAreaApi | null>(null)
export const useParentArea = () => {
  const v = useContext(Ctx)
  if (!v) throw new Error(tr('useParentArea fuori dal provider'))
  return v
}

export function ParentAreaProvider({ children }: { children: ReactNode }) {
  const [asking, setAsking] = useState<null | { hasPin: boolean }>(null)
  const resolver = useRef<((ok: boolean) => void) | null>(null)

  const requireUnlock = useCallback(async () => {
    const { data, error } = await supabase.rpc('parent_area_status')
    if (error) return false
    const st = data as { has_pin: boolean; unlocked: boolean } | null
    if (st?.unlocked) return true
    setAsking({ hasPin: Boolean(st?.has_pin) })
    return new Promise<boolean>((res) => { resolver.current = res })
  }, [])

  const lock = useCallback(async () => { await supabase.rpc('lock_parent_area') }, [])

  const finish = (ok: boolean) => {
    setAsking(null)
    resolver.current?.(ok)
    resolver.current = null
  }

  return (
    <Ctx.Provider value={{ requireUnlock, lock }}>
      {children}
      {asking && <PinSheet hasPin={asking.hasPin} onDone={finish} />}
    </Ctx.Provider>
  )
}

function PinSheet({ hasPin, onDone }: { hasPin: boolean; onDone: (ok: boolean) => void }) {
  const [forgot, setForgot] = useState(false)
  const [pin, setPin] = useState('')
  const [pin2, setPin2] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setErr(null)
    if (!/^\d{4,6}$/.test(pin)) return setErr(tr('Il PIN ha da 4 a 6 cifre.'))
    setBusy(true)
    try {
      if (!hasPin) {
        if (pin !== pin2) { setErr(tr('I due PIN non coincidono.')); return }
        const { error } = await supabase.rpc('set_parent_pin', { p_new_pin: pin })
        if (error) throw error
      }
      const { data, error } = await supabase.rpc('unlock_parent_area', { p_pin: pin })
      if (error) throw error
      if (data) onDone(true)
      else { setErr(tr('PIN sbagliato. Dopo 5 errori l’area resta bloccata per 15 minuti.')); setPin('') }
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  if (forgot) return <ForgotPin onDone={onDone} />

  return (
    <Sheet title={hasPin ? tr('Area genitori') : tr('Scegli il tuo PIN genitori')} onClose={() => onDone(false)}>
      <form onSubmit={submit} className="form">
        <p className="muted"><Lock size={16} /> {hasPin
          ? tr('Inserisci il PIN. Resta sbloccata per 10 minuti su questo account.')
          : tr('Serve per inviti, regole della casa e rimozione membri. Non condividerlo con i ragazzi.')}</p>
        <label>{tr('PIN')}
          <input inputMode="numeric" autoComplete="off" pattern="\d*" maxLength={6} value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} className="pin-input" />
        </label>
        {!hasPin && (
          <label>{tr('Ripeti il PIN')}
            <input inputMode="numeric" autoComplete="off" pattern="\d*" maxLength={6} value={pin2}
              onChange={(e) => setPin2(e.target.value.replace(/\D/g, ''))} className="pin-input" />
          </label>
        )}
        <ErrorNote text={err} />
        <button className="btn primary" disabled={busy}>{busy ? tr('Controllo…') : tr('Sblocca')}</button>
        {hasPin && <button type="button" className="link" onClick={() => setForgot(true)}>{tr('Ho dimenticato il PIN')}</button>}
      </form>
    </Sheet>
  )
}

/** PIN dimenticato: si rifà l'accesso con la password, poi si sceglie un PIN nuovo. */
function ForgotPin({ onDone }: { onDone: (ok: boolean) => void }) {
  const [hasMfa, setHasMfa] = useState(false)
  const [code, setCode] = useState('')
  useEffect(() => { void supabase.auth.mfa.listFactors().then(({ data }) => setHasMfa((data?.totp.length ?? 0) > 0)) }, [])
  const [password, setPassword] = useState('')
  const [pin, setPin] = useState('')
  const [pin2, setPin2] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setErr(null)
    if (!/^\d{4,6}$/.test(pin)) return setErr(tr('Il PIN ha da 4 a 6 cifre.'))
    if (pin !== pin2) return setErr(tr('I due PIN non coincidono.'))
    setBusy(true)
    try {
      const { data: u } = await supabase.auth.getUser()
      const email = u.user?.email
      if (!email) throw new Error(tr('Rifai l’accesso e riprova.'))
      const { error: e1 } = await supabase.auth.signInWithPassword({ email, password })
      if (e1) throw e1
      if (hasMfa) {
        const { data: f } = await supabase.auth.mfa.listFactors()
        const v = await supabase.auth.mfa.challengeAndVerify({ factorId: f!.totp[0].id, code: code.trim() })
        if (v.error) throw new Error(tr('Codice dell’app di autenticazione non valido.'))
      }
      const { error: e2 } = await supabase.rpc('reset_parent_pin', { p_new_pin: pin })
      if (e2) throw e2
      const { data, error: e3 } = await supabase.rpc('unlock_parent_area', { p_pin: pin })
      if (e3) throw e3
      onDone(Boolean(data))
    } catch (e) {
      setErr(errorText(e))
    } finally { setBusy(false) }
  }
  return (
    <Sheet title={tr('Nuovo PIN genitori')} onClose={() => onDone(false)}>
      <form onSubmit={submit} className="form">
        <p className="muted">{tr('Per sicurezza scrivi la password del tuo account, poi scegli un PIN nuovo.')}</p>
        <label>{tr('La tua password')}<input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        {hasMfa && <label>{tr('Codice dell\'app di autenticazione')}<input inputMode="numeric" autoComplete="one-time-code" maxLength={6} className="code-input" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></label>}
        <label>{tr('Nuovo PIN')}<input inputMode="numeric" autoComplete="off" maxLength={6} className="pin-input" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} /></label>
        <label>{tr('Ripeti il PIN')}<input inputMode="numeric" autoComplete="off" maxLength={6} className="pin-input" value={pin2} onChange={(e) => setPin2(e.target.value.replace(/\D/g, ''))} /></label>
        <ErrorNote text={err} />
        <button className="btn primary" disabled={busy}>{busy ? tr('Controllo…') : tr('Salva il nuovo PIN')}</button>
      </form>
    </Sheet>
  )
}
