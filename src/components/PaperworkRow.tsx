import { PenLine, Euro, DollarSign, Trash2 } from 'lucide-react'
import { getCurrency } from '../lib/dates'
import { supabase } from '../lib/supabase'
import { useFamily } from '../lib/family'
import { euro } from '../lib/dates'
import type { Paperwork } from '../lib/types'
import { Countdown, Who } from './ui'
import { tr } from '../lib/i18n'

export function PaperworkRow({ p }: { p: Paperwork }) {
  const { memberById, isParent } = useFamily()
  const doneBy = memberById(p.done_by)
  async function toggle() {
    await supabase.from('paperwork').update({ done_at: p.done_at ? null : new Date().toISOString() }).eq('id', p.id)
  }
  async function remove() {
    if (window.confirm(tr('Eliminare "{0}"?', p.title))) await supabase.from('paperwork').delete().eq('id', p.id)
  }
  return (
    <div className={`row row-stack ${p.done_at ? 'is-done' : ''}`}>
      <label className="row-main">
        <input type="checkbox" checked={Boolean(p.done_at)} disabled={!isParent} onChange={toggle}
          aria-label={p.done_at ? tr('Segna come da fare') : tr('Segna come fatto')} />
        <span className="row-title">
          {p.kind === 'firma' ? <PenLine size={16} aria-hidden /> : (getCurrency() === 'ARS' ? <DollarSign size={16} aria-hidden /> : <Euro size={16} aria-hidden />)} {p.title}
        </span>
      </label>
      <div className="row-under">
          <span className="row-meta">
        <span className="tag">{p.kind === 'firma' ? tr('Da firmare') : tr('Da pagare')}</span>
        <Who member={memberById(p.concerns_member_id)} />
        {p.amount_cents != null && <b className="amount">{euro(p.amount_cents)}</b>}
        {p.due_on && !p.done_at && <Countdown day={p.due_on} />}
        {p.done_at && doneBy && <span>{tr('fatto da')}{' '}{doneBy.display_name}</span>}
          </span>
        {isParent && <button className="icon-btn subtle row-trash" onClick={remove} aria-label={`Elimina ${p.title}`}><Trash2 size={18} /></button>}
      </div>
    </div>
  )
}
