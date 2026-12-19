import { useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { write } from '../lib/offline'
import { supabase } from '../lib/supabase'
import { useFamily } from '../lib/family'
import { hhmm } from '../lib/dates'
import { KIND_LABEL } from '../lib/types'
import type { AgendaItem } from '../lib/types'
import { Countdown, Who } from './ui'
import { tr } from '../lib/i18n'

export function AgendaRow({ item, showCountdown = false, compact = false }: { item: AgendaItem; showCountdown?: boolean; compact?: boolean }) {
  const { memberById, isParent, me } = useFamily()
  const who = memberById(item.concerns_member_id)
  const driver = memberById(item.driver_member_id)
  const canToggle = isParent || item.concerns_member_id === me.id
  const canDelete = isParent || (item.created_by === me.id && item.concerns_member_id === me.id)

  const [done, setDone] = useState(item.done)
  useEffect(() => setDone(item.done), [item.done])
  async function toggle() {
    const next = !done
    setDone(next)
    const { error } = await write({ kind: 'update', table: 'agenda_items', values: { done: next }, match: { id: item.id } })
    if (error) setDone(!next)
  }
  async function remove() {
    if (window.confirm(tr('Eliminare "{0}"?', item.title))) await supabase.from('agenda_items').delete().eq('id', item.id)
  }

  return (
    <div className={`row row-stack ${done ? 'is-done' : ''}`}>
      <label className="row-main">
        <input type="checkbox" checked={done} disabled={!canToggle} onChange={toggle}
          aria-label={done ? tr('Segna come da fare') : tr('Segna come fatto')} />
        <span className="row-title">{item.at_time && <b className="time">{hhmm(item.at_time)}</b>}{item.title}</span>
      </label>
      {(!compact || showCountdown) && (
        <div className="row-under">
          <span className="row-meta">
          {!compact && <span className="tag">{KIND_LABEL[item.kind]}</span>}
          {!compact && item.subject && <span className="tag tag-soft">{item.subject}</span>}
          {!compact && <Who member={who} />}
          {showCountdown && <Countdown day={item.day} />}
          {!compact && driver && <span>{tr('accompagna')}{' '}{driver.display_name}</span>}
          {!compact && item.notes && <span className="note">{item.notes}</span>}
          </span>
          {canDelete && !compact && (
            <button className="icon-btn subtle row-trash" onClick={remove} aria-label={`Elimina ${item.title}`}><Trash2 size={18} /></button>
          )}
        </div>
      )}
    </div>
  )
}
