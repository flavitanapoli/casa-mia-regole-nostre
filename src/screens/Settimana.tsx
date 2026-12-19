import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { useFamily, useLive } from '../lib/family'
import { addDays, dayColor, iso, monthName, parseDay, startOfWeek, today, weekdayName } from '../lib/dates'
import type { AgendaItem, Paperwork } from '../lib/types'
import { Segmented } from '../components/ui'
import { AgendaRow } from '../components/AgendaRow'
import { useSections } from '../lib/sections'
import { AddSheet } from '../components/AddSheet'
import { tr } from '../lib/i18n'

export function Settimana() {
  const { family, memberById } = useFamily()
  const agenda = useLive<AgendaItem>('agenda_items', family.id, [{ column: 'day' }, { column: 'at_time' }])
  const { showKind } = useSections()
  const paper = useLive<Paperwork>('paperwork', family.id, [{ column: 'due_on' }])
  const [view, setView] = useState<'week' | 'month'>('week')
  const [anchor, setAnchor] = useState(() => new Date())
  const [selected, setSelected] = useState<string | null>(null)
  const [addDay, setAddDay] = useState<string | null>(null)
  const t = today()

  const byDay = useMemo(() => {
    const m = new Map<string, AgendaItem[]>()
    for (const i of agenda.rows) if (showKind(i.kind)) m.set(i.day, [...(m.get(i.day) ?? []), i])
    return m
  }, [agenda.rows, showKind])
  const paperByDay = useMemo(() => {
    const m = new Map<string, Paperwork[]>()
    for (const p of paper.rows) if (p.due_on && !p.done_at) m.set(p.due_on, [...(m.get(p.due_on) ?? []), p])
    return m
  }, [paper.rows])

  const weekStart = startOfWeek(anchor)
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))

  const monthStart = new Date(anchor.getFullYear(), anchor.getMonth(), 1)
  const gridStart = startOfWeek(monthStart)
  const monthDays = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i))

  function shift(n: number) {
    const d = new Date(anchor)
    if (view === 'week') d.setDate(d.getDate() + 7 * n)
    else d.setMonth(d.getMonth() + n)
    setAnchor(d)
    setSelected(null)
  }

  const label = view === 'week'
    ? `${weekDays[0].getDate()} ${monthName(weekDays[0].getMonth()).slice(0, 3)} – ${weekDays[6].getDate()} ${monthName(weekDays[6].getMonth()).slice(0, 3)}`
    : `${monthName(anchor.getMonth())} ${anchor.getFullYear()}`

  return (
    <div className="screen">
      <div className="toolbar">
        <Segmented label={tr('Vista')} value={view} onChange={(v) => { setView(v); setSelected(null) }}
          options={[{ id: 'week', label: tr('Settimana') }, { id: 'month', label: tr('Mese') }]} />
        <div className="nav-period">
          <button className="icon-btn" onClick={() => shift(-1)} aria-label={tr('Precedente')}><ChevronLeft /></button>
          <span className="period">{label}</span>
          <button className="icon-btn" onClick={() => shift(1)} aria-label={tr('Successiva')}><ChevronRight /></button>
        </div>
        <button className="btn small ghost" onClick={() => { setAnchor(new Date()); setSelected(null) }}>{tr('Oggi')}</button>
      </div>

      {view === 'week' ? (
        <div className="week">
          {weekDays.map((d) => {
            const key = iso(d)
            const items = byDay.get(key) ?? []
            const papers = paperByDay.get(key) ?? []
            return (
              <section key={key} className={`day ${key === t ? 'is-today' : ''}`} style={{ background: dayColor(d) }}>
                <header>
                  <h3><span className="dname">{weekdayName(d)}</span> {d.getDate()}</h3>
                  {key === t && <span className="pill pill-urgent">{tr('oggi')}</span>}
                  <button className="icon-btn subtle" onClick={() => setAddDay(key)} aria-label={tr('Aggiungi a {0} {1}', weekdayName(d), d.getDate())}><Plus size={18} /></button>
                </header>
                {items.length === 0 && papers.length === 0 && <p className="muted small">{tr('Libero')}</p>}
                {items.map((i) => <AgendaRow key={i.id} item={i} compact />)}
                {papers.map((p) => (
                  <div key={p.id} className="row"><span className="row-title">{p.kind === 'firma' ? tr('Firmare') : tr('Pagare')}: {p.title}</span>
                    <span className="row-side">{memberById(p.concerns_member_id)?.display_name ?? ''}</span></div>
                ))}
              </section>
            )
          })}
        </div>
      ) : (
        <>
          <div className="month" role="grid" aria-label={label}>
            {['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'].map((n) => <div key={n} className="mhead" role="columnheader">{n}</div>)}
            {monthDays.map((d) => {
              const key = iso(d)
              const n = (byDay.get(key)?.length ?? 0) + (paperByDay.get(key)?.length ?? 0)
              const out = d.getMonth() !== anchor.getMonth()
              return (
                <button key={key} role="gridcell" className={`mday ${out ? 'out' : ''} ${key === t ? 'is-today' : ''} ${selected === key ? 'sel' : ''}`}
                  style={{ background: out ? undefined : dayColor(d) }} onClick={() => setSelected(key)}
                  aria-label={`${d.getDate()} ${monthName(d.getMonth())}: ${n === 0 ? tr('niente') : n === 1 ? tr('1 cosa') : tr('{0} cose', n)}`}>
                  <span>{d.getDate()}</span>
                  {n > 0 && <span className="count">{n}</span>}
                </button>
              )
            })}
          </div>
          {selected && (
            <section className="card">
              <header className="card-head">
                <h2>{weekdayName(parseDay(selected))} {parseDay(selected).getDate()} {monthName(parseDay(selected).getMonth())}</h2>
                <button className="btn small" onClick={() => setAddDay(selected)}><Plus size={16} /> {tr('Aggiungi')}</button>
              </header>
              {(byDay.get(selected) ?? []).map((i) => <AgendaRow key={i.id} item={i} />)}
              {(paperByDay.get(selected) ?? []).map((p) => <p key={p.id} className="row">{p.kind === 'firma' ? tr('Firmare') : tr('Pagare')}: {p.title}</p>)}
              {!(byDay.get(selected)?.length || paperByDay.get(selected)?.length) && <p className="empty">{tr('Giorno libero.')}</p>}
            </section>
          )}
        </>
      )}
      {addDay && <AddSheet defaultDay={addDay} onClose={() => setAddDay(null)} />}
    </div>
  )
}

