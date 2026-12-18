import { createContext, useCallback, useContext, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Lock } from 'lucide-react'
import { supabase, errorText } from '../lib/supabase'
import { ErrorNote, Sheet } from './ui'

interface ParentAreaApi {
  /** Chiede il PIN se serve. Risolve true quando l'area genitori è sbloccata (lato server). */
  requireUnlock: () => Promise<boolean>
  lock: () => Promise<void>
}

const Ctx = createContext<ParentAreaApi | null>(null)
export const useParentArea = () => {
  const v = useContext(Ctx)
  if (!v) throw new Error('useParentArea fuori dal provider')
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
  const [pin, setPin] = useState('')
  const [pin2, setPin2] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setErr(null)
    if (!/^\d{4,6}$/.test(pin)) return setErr('Il PIN ha da 4 a 6 cifre.')
    setBusy(true)
    try {
      if (!hasPin) {
        if (pin !== pin2) { setErr('I due PIN non coincidono.'); return }
        const { error } = await supabase.rpc('set_parent_pin', { p_new_pin: pin })
        if (error) throw error
      }
      const { data, error } = await supabase.rpc('unlock_parent_area', { p_pin: pin })
      if (error) throw error
      if (data) onDone(true)
      else { setErr('PIN sbagliato. Dopo 5 errori l\u2019area resta bloccata per 15 minuti.'); setPin('') }
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet title={hasPin ? 'Area genitori' : 'Scegli il tuo PIN genitori'} onClose={() => onDone(false)}>
      <form onSubmit={submit} className="form">
        <p className="muted"><Lock size={16} /> {hasPin
          ? 'Inserisci il PIN. Resta sbloccata per 10 minuti su questo account.'
          : 'Serve per inviti, accordi e rimozione membri. Non condividerlo con i ragazzi.'}</p>
        <label>PIN
          <input inputMode="numeric" autoComplete="off" pattern="\d*" maxLength={6} value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} className="pin-input" />
        </label>
        {!hasPin && (
          <label>Ripeti il PIN
            <input inputMode="numeric" autoComplete="off" pattern="\d*" maxLength={6} value={pin2}
              onChange={(e) => setPin2(e.target.value.replace(/\D/g, ''))} className="pin-input" />
          </label>
        )}
        <ErrorNote text={err} />
        <button className="btn primary" disabled={busy}>{busy ? 'Controllo…' : 'Sblocca'}</button>
      </form>
    </Sheet>
  )
}
