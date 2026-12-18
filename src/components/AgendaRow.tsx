import { Trash2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useFamily } from '../lib/family'
import { hhmm } from '../lib/dates'
import { KIND_LABEL } from '../lib/types'
import type { AgendaItem } from '../lib/types'
import { Countdown, Who } from './ui'

export function AgendaRow({ item, showCountdown = false, compact = false }: { item: AgendaItem; showCountdown?: boolean; compact?: boolean }) {
  const { memberById, isParent, me } = useFamily()
  const who = memberById(item.concerns_member_id)
  const driver = memberById(item.driver_member_id)
  const canToggle = isParent || item.concerns_member_id === me.id
  const canDelete = isParent || (item.created_by === me.id && item.concerns_member_id === me.id)

  async function toggle() {
    await supabase.from('agenda_items').update({ done: !item.done }).eq('id', item.id)
  }
  async function remove() {
    if (window.confirm(`Eliminare "${item.title}"?`)) await supabase.from('agenda_items').delete().eq('id', item.id)
  }

  return (
    <div className={`row ${item.done ? 'is-done' : ''}`}>
      <label className="row-main">
        <input type="checkbox" checked={item.done} disabled={!canToggle} onChange={toggle}
          aria-label={item.done ? 'Segna come da fare' : 'Segna come fatto'} />
        <span className="row-text">
          <span className="row-title">{item.title}</span>
          {!compact && (
            <span className="row-meta">
              <span className="tag">{KIND_LABEL[item.kind]}</span>
              {item.subject && <span className="tag tag-soft">{item.subject}</span>}
              <Who member={who} />
              {driver && <span>accompagna {driver.display_name}</span>}
              {item.notes && <span className="note">{item.notes}</span>}
            </span>
          )}
        </span>
      </label>
      <span className="row-side">
        {item.at_time && <b>{hhmm(item.at_time)}</b>}
        {showCountdown && <Countdown day={item.day} />}
        {canDelete && !compact && (
          <button className="icon-btn subtle" onClick={remove} aria-label={`Elimina ${item.title}`}><Trash2 size={18} /></button>
        )}
      </span>
    </div>
  )
}
