import { useState } from 'react'
import { supabase, errorText } from '../lib/supabase'
import { useFamily } from '../lib/family'
import { today, exampleAmount } from '../lib/dates'
import type { AgendaKind } from '../lib/types'
import { useSections } from '../lib/sections'
import { ErrorNote, Segmented, Sheet } from './ui'
import { tr } from '../lib/i18n'

type What = AgendaKind | 'firma' | 'pagamento'

/** "Aggiungi": genitori inseriscono per tutti; ragazzi solo cose proprie. */
export function AddSheet({ onClose, defaultDay }: { onClose: () => void; defaultDay?: string }) {
  const { me, members, isParent } = useFamily()
  const { has } = useSections()
  const [what, setWhat] = useState<What>(isParent || !has('scuola') ? 'impegno' : 'verifica')
  const [title, setTitle] = useState('')
  const [day, setDay] = useState(defaultDay ?? today())
  const [time, setTime] = useState('')
  const [concerns, setConcerns] = useState<string>(isParent ? '' : me.id)
  const [driver, setDriver] = useState('')
  const [amount, setAmount] = useState('')
  const [notes, setNotes] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const paper = what === 'firma' || what === 'pagamento'
  const kinds: { id: What; label: string }[] = [
    { id: 'impegno', label: tr('Impegno') },
    ...(has('scuola') ? [{ id: 'verifica' as What, label: tr('Verifica') }] : []),
    { id: 'scadenza', label: tr('Scadenza') },
    ...(isParent ? [{ id: 'firma' as What, label: tr('Da firmare') }, { id: 'pagamento' as What, label: tr('Da pagare') }] : []),
  ]

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setErr(null)
    setBusy(true)
    try {
      if (paper) {
        const cents = amount ? Math.round(Number(amount.replace(',', '.')) * 100) : null
        if (cents != null && (Number.isNaN(cents) || cents < 0)) throw new Error(tr('Importo non valido.'))
        const { error } = await supabase.from('paperwork').insert({
          title, kind: what, amount_cents: what === 'pagamento' ? cents : null,
          due_on: day || null, concerns_member_id: concerns || null,
        })
        if (error) throw error
      } else {
        const { error } = await supabase.from('agenda_items').insert({
          title, kind: what, day, at_time: time || null, notes: notes || null,
          concerns_member_id: concerns || null, driver_member_id: driver || null,
        })
        if (error) throw error
      }
      onClose()
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const parents = members.filter((m) => m.role === 'parent')

  return (
    <Sheet title={tr('Aggiungi')} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <Segmented label={tr('Tipo')} value={what} onChange={setWhat} options={kinds} wrap />
        <label>{tr('Cosa')}
          <input required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)}
            placeholder={paper ? tr('Es. Autorizzazione gita') : tr('Es. Verifica di storia')} />
        </label>
        <div className="row2">
          <label>{paper ? tr('Entro il') : tr('Giorno')}
            <input type="date" required={!paper} value={day} onChange={(e) => setDay(e.target.value)} />
          </label>
          {!paper && (
            <label>{tr('Ora (facoltativa)')}
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </label>
          )}
          {what === 'pagamento' && (
            <label>{tr('Importo €')}
              <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={exampleAmount(48)} />
            </label>
          )}
        </div>
        {isParent ? (
          <label>{tr('Chi riguarda')}
            <select value={concerns} onChange={(e) => setConcerns(e.target.value)}>
              <option value="">{tr('Tutta la famiglia')}</option>
              {members.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}
            </select>
          </label>
        ) : (
          <p className="muted small">{tr('Lo vedi tu e i tuoi genitori. Per cose di tutta la famiglia chiedi a un genitore.')}</p>
        )}
        {!paper && isParent && (
          <label>{tr('Chi accompagna (facoltativo)')}
            <select value={driver} onChange={(e) => setDriver(e.target.value)}>
              <option value="">{tr('Nessuno / da solo')}</option>
              {parents.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}
            </select>
          </label>
        )}
        {!paper && (
          <label>{tr('Note (facoltative)')}
            <textarea maxLength={500} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
        )}
        <ErrorNote text={err} />
        <button className="btn primary" disabled={busy}>{busy ? tr('Salvo…') : tr('Aggiungi')}</button>
      </form>
    </Sheet>
  )
}
