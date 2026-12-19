import { useState } from 'react'
import { supabase, errorText } from '../lib/supabase'
import { ErrorNote, Segmented } from '../components/ui'
import { CreateWizard } from './CreateWizard'
import { MEMBER_COLORS } from '../lib/types'
import { tr } from '../lib/i18n'

export function Onboarding({ inviteCode, onDone, onLogout }: { inviteCode: string | null; onDone: () => void; onLogout: () => void }) {
  const [path, setPath] = useState<'choose' | 'create' | 'join'>(inviteCode ? 'join' : 'choose')
  if (path === 'create') return <CreateWizard onDone={onDone} onBack={() => setPath('choose')} />
  return (
    <div className="auth">
      <div className="brand">
        <h1>{tr('Benvenuta, benvenuto')}</h1>
        <p>{tr('Per iniziare serve una famiglia.')}</p>
      </div>
      {path === 'choose' ? (
        <div className="choices">
          <button className="choice" onClick={() => setPath('create')}>
            <b>{tr('Creo la mia famiglia')}</b>
            <span className="muted">{tr('Sono un genitore e inizio io. Poi invito gli altri.')}</span>
          </button>
          <button className="choice" onClick={() => setPath('join')}>
            <b>{tr('Mi hanno invitato')}</b>
            <span className="muted">{tr('Ho ricevuto un link o un codice da un genitore.')}</span>
          </button>
        </div>
      ) : (
        <div className="card form">
          <h2>{tr('Entra nella tua famiglia')}</h2>
          <JoinFamily code={inviteCode} onDone={onDone} />
          {!inviteCode && <button className="link" onClick={() => setPath('choose')}>{tr('Indietro')}</button>}
        </div>
      )}
      <button className="link center" onClick={onLogout}>{tr('Esci')}</button>
    </div>
  )
}

function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="colors" role="radiogroup" aria-label={tr('Il tuo colore')}>
      {MEMBER_COLORS.map((c) => (
        <button type="button" key={c} role="radio" aria-checked={value === c} aria-label={`Colore ${c}`}
          className={value === c ? 'swatch on' : 'swatch'} style={{ background: c }} onClick={() => onChange(c)} />
      ))}
    </div>
  )
}

function JoinFamily({ code: initial, onDone }: { code: string | null; onDone: () => void }) {
  const [code, setCode] = useState(initial ?? '')
  const [name, setName] = useState('')
  const [teen, setTeen] = useState<'parent' | 'teen'>('teen')
  const [year, setYear] = useState('')
  const [confirm14, setConfirm14] = useState(false)
  const [color, setColor] = useState(MEMBER_COLORS[2])
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setErr(null)
    const y = Number(year)
    if (teen === 'teen') {
      if (!y || new Date().getFullYear() - y < 14 || !confirm14) {
        return setErr(tr('Per usare l’app servono almeno 14 anni compiuti.'))
      }
    }
    setBusy(true)
    const { error } = await supabase.rpc('accept_invite', {
      p_code: code, p_display_name: name || null,
      p_birth_year: teen === 'teen' ? y : null, p_confirm_14: teen === 'teen' ? confirm14 : false, p_color: color,
    })
    setBusy(false)
    if (error) setErr(errorText(error))
    else { window.history.replaceState(null, '', '/'); onDone() }
  }

  return (
    <form onSubmit={submit} className="form">
      <label>{tr('Codice invito')}
        <input required autoCapitalize="characters" autoComplete="off" maxLength={14} className="code-input"
          value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
      </label>
      <label>{tr('Il tuo nome')}
        <input maxLength={40} placeholder={tr('Come ti chiamano in famiglia')} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <Segmented label={tr('Chi sei')} value={teen} onChange={setTeen}
        options={[{ id: 'teen', label: tr('Figlio o figlia') }, { id: 'parent', label: tr('Genitore') }]} />
      {teen === 'teen' && (
        <>
          <label>{tr('Anno di nascita')}
            <input inputMode="numeric" maxLength={4} value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, ''))} />
          </label>
          <label className="check">
            <input type="checkbox" checked={confirm14} onChange={(e) => setConfirm14(e.target.checked)} />
            {tr('Ho già compiuto 14 anni')}
          </label>
        </>
      )}
      <div className="field"><span>{tr('Il tuo colore')}</span><ColorPicker value={color} onChange={setColor} /></div>
      <ErrorNote text={err} />
      <button className="btn primary" disabled={busy}>{busy ? tr('Entro…') : tr('Entra in famiglia')}</button>
      <p className="muted small">{tr('Il ruolo vero lo decide l\'invito che ti ha mandato il genitore.')}</p>
    </form>
  )
}
