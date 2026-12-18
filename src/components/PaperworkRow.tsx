import { PenLine, Euro, Trash2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useFamily } from '../lib/family'
import { euro } from '../lib/dates'
import type { Paperwork } from '../lib/types'
import { Countdown, Who } from './ui'

export function PaperworkRow({ p }: { p: Paperwork }) {
  const { memberById, isParent } = useFamily()
  const doneBy = memberById(p.done_by)
  async function toggle() {
    await supabase.from('paperwork').update({ done_at: p.done_at ? null : new Date().toISOString() }).eq('id', p.id)
  }
  async function remove() {
    if (window.confirm(`Eliminare "${p.title}"?`)) await supabase.from('paperwork').delete().eq('id', p.id)
  }
  return (
    <div className={`row ${p.done_at ? 'is-done' : ''}`}>
      <label className="row-main">
        <input type="checkbox" checked={Boolean(p.done_at)} disabled={!isParent} onChange={toggle}
          aria-label={p.done_at ? 'Segna come da fare' : 'Segna come fatto'} />
        <span className="row-text">
          <span className="row-title">
            {p.kind === 'firma' ? <PenLine size={16} aria-hidden /> : <Euro size={16} aria-hidden />} {p.title}
          </span>
          <span className="row-meta">
            <span className="tag">{p.kind === 'firma' ? 'Da firmare' : 'Da pagare'}</span>
            <Who member={memberById(p.concerns_member_id)} />
            {p.done_at && doneBy && <span>fatto da {doneBy.display_name}</span>}
          </span>
        </span>
      </label>
      <span className="row-side">
        {p.amount_cents != null && <b>{euro(p.amount_cents)}</b>}
        {p.due_on && !p.done_at && <Countdown day={p.due_on} />}
        {isParent && <button className="icon-btn subtle" onClick={remove} aria-label={`Elimina ${p.title}`}><Trash2 size={18} /></button>}
      </span>
    </div>
  )
}
