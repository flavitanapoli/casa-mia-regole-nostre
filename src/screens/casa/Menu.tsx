import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Heart, Pencil, Plus, RotateCcw } from 'lucide-react'
import { supabase, errorText } from '../../lib/supabase'
import { useFamily, useLive } from '../../lib/family'
import { addDays, dayColor, iso, parseDay, shortDate, startOfWeek, today, weekdayName } from '../../lib/dates'
import { teenOfWeek } from '../../lib/rotation'
import type { MenuEntry, MenuLike } from '../../lib/types'
import { Card, Empty, ErrorNote, Segmented, Sheet, Who } from '../../components/ui'
import { tr } from '../../lib/i18n'

/**
 * Menu della settimana: lo propone a turno un ragazzo, tutti possono aggiungere.
 * Il cuore non cancella mai niente: serve a far tornare i piatti più amati.
 */
export function Menu() {
  const { family, members, me, memberById } = useFamily()
  const entries = useLive<MenuEntry>('menu_entries', family.id, [{ column: 'day' }])
  const likes = useLive<MenuLike>('menu_likes', family.id)
  const [monday, setMonday] = useState(() => startOfWeek(new Date()))
  const [editing, setEditing] = useState<{ day: string; entry?: MenuEntry; dish?: string } | null>(null)
  const days = Array.from({ length: 7 }, (_, i) => iso(addDays(monday, i)))
  const proposer = teenOfWeek(members, days[0])

  const likesOf = (id: string) => likes.rows.filter((l) => l.entry_id === id)
  const favorites = useMemo(() => {
    const byDish = new Map<string, { dish: string; hearts: number; times: number }>()
    for (const e of entries.rows) {
      const key = e.dish.trim().toLowerCase()
      const cur = byDish.get(key) ?? { dish: e.dish.trim(), hearts: 0, times: 0 }
      cur.hearts += likes.rows.filter((l) => l.entry_id === e.id).length
      cur.times += 1
      byDish.set(key, cur)
    }
    return [...byDish.values()].filter((f) => f.hearts > 0).sort((a, b) => b.hearts - a.hearts).slice(0, 8)
  }, [entries.rows, likes.rows])

  async function toggleLike(e: MenuEntry) {
    const mine = likes.rows.some((l) => l.entry_id === e.id && l.member_id === me.id)
    if (mine) await supabase.from('menu_likes').delete().match({ entry_id: e.id, member_id: me.id })
    else await supabase.from('menu_likes').insert({ entry_id: e.id })
    void likes.reload()
  }

  return (
    <>
      <div className="toolbar">
        <div className="nav-period">
          <button className="icon-btn" onClick={() => setMonday((m) => addDays(m, -7))} aria-label={tr('Settimana prima')}><ChevronLeft /></button>
          <span className="period">{shortDate(days[0])} – {shortDate(days[6])}</span>
          <button className="icon-btn" onClick={() => setMonday((m) => addDays(m, 7))} aria-label={tr('Settimana dopo')}><ChevronRight /></button>
        </div>
        {proposer && (
          <span className="pill pill-soon">{tr('Propone il menu:')}{' '}{proposer.id === me.id ? 'tu' : proposer.display_name}</span>
        )}
      </div>

      <div className="week">
        {days.map((d) => {
          const dayEntries = entries.rows.filter((e) => e.day === d).sort((a, b) => a.meal.localeCompare(b.meal) * -1)
          return (
            <section key={d} className={`day ${d === today() ? 'is-today' : ''}`} style={{ background: dayColor(parseDay(d)) }}>
              <header>
                <h3><span className="dname">{weekdayName(parseDay(d))}</span> {parseDay(d).getDate()}</h3>
                <button className="icon-btn subtle" onClick={() => setEditing({ day: d })} aria-label={tr('Proponi un piatto per {0}', weekdayName(parseDay(d)))}><Plus size={18} /> <span className="small">{tr('Proponi')}</span></button>
              </header>
              {dayEntries.length === 0 && <p className="muted small">{tr('Ancora da decidere')}</p>}
              {dayEntries.map((e) => {
                const ls = likesOf(e.id)
                const mine = ls.some((l) => l.member_id === me.id)
                return (
                  <div className="row" key={e.id}>
                    <span className="row-text">
                      <span className="row-title">{e.dish}</span>
                      <span className="row-meta">
                        <span className="tag">{e.meal}</span>
                        {memberById(e.created_by) && <Who member={memberById(e.created_by)} label={`propone ${memberById(e.created_by)!.display_name}`} />}
                        {e.notes && <span className="note">{e.notes}</span>}
                      </span>
                    </span>
                    <span className="row-side">
                      <button className={`heart ${mine ? 'on' : ''}`} onClick={() => toggleLike(e)} aria-pressed={mine}
                        aria-label={mine ? tr('Togli mi piace a {0}', e.dish) : tr('Mi piace {0}', e.dish)}
                        title={ls.map((l) => memberById(l.member_id)?.display_name).filter(Boolean).join(', ')}>
                        <Heart size={18} fill={mine ? 'currentColor' : 'none'} aria-hidden />{ls.length > 0 && <b>{ls.length}</b>}
                      </button>
                      <button className="icon-btn subtle" onClick={() => setEditing({ day: d, entry: e })} aria-label={`Modifica ${e.dish}`}><Pencil size={16} /></button>
                    </span>
                  </div>
                )
              })}
            </section>
          )
        })}
      </div>

      <Card title={tr('I più amati')} icon={<Heart size={20} />}>
        {favorites.length === 0 ? <Empty>{tr('Mettete un cuore ai piatti che vi piacciono: qui torneranno fuori quando non sapete cosa cucinare.')}</Empty>
          : favorites.map((f) => (
            <div className="row" key={f.dish}>
              <span className="row-text"><span className="row-title">{f.dish}</span>
                <span className="row-meta">{f.hearts === 1 ? tr('1 cuore') : tr('{0} cuori', f.hearts)} {tr('· fatto')}{' '}{f.times === 1 ? tr('1 volta') : tr('{0} volte', f.times)}</span></span>
              <button className="btn small ghost" onClick={() => setEditing({ day: nextFreeDay(days, entries.rows), dish: f.dish })}>
                <RotateCcw size={16} /> {tr('Rimetti in menu')}
              </button>
            </div>
          ))}
      </Card>

      {editing && <MenuSheet day={editing.day} entry={editing.entry} dish={editing.dish} onClose={() => setEditing(null)} />}
    </>
  )
}

function nextFreeDay(days: string[], entries: MenuEntry[]): string {
  const t = today()
  return days.find((d) => d >= t && !entries.some((e) => e.day === d && e.meal === 'cena')) ?? t
}

function MenuSheet({ day: initialDay, entry, dish: initialDish, onClose }: { day: string; entry?: MenuEntry; dish?: string; onClose: () => void }) {
  const { me, isParent } = useFamily()
  const [day, setDay] = useState(entry?.day ?? initialDay)
  const [meal, setMeal] = useState<MenuEntry['meal']>(entry?.meal ?? 'cena')
  const [dish, setDish] = useState(entry?.dish ?? initialDish ?? '')
  const [notes, setNotes] = useState(entry?.notes ?? '')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const canEdit = !entry || isParent || entry.created_by === me.id

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setErr(null)
    const row = { day, meal, dish: dish.trim(), notes: notes.trim() || null }
    const { error } = entry
      ? await supabase.from('menu_entries').update(row).eq('id', entry.id)
      : await supabase.from('menu_entries').insert(row)
    setBusy(false)
    if (error) setErr(error.code === '23505' ? tr('Per quel pasto c\'è già un piatto: modificalo oppure scegli pranzo.') : errorText(error))
    else onClose()
  }
  async function remove() {
    if (entry && window.confirm(tr('Togliere "{0}" dal menu di quel giorno? Vanno via anche i suoi cuori.', entry.dish))) {
      await supabase.from('menu_entries').delete().eq('id', entry.id)
      onClose()
    }
  }

  if (!canEdit) {
    return (
      <Sheet title={entry!.dish} onClose={onClose}>
        <p className="muted">{tr('Lo può cambiare chi l\'ha proposto o un genitore. Se non ti convince, metti il cuore a un\'alternativa o proponila per un altro giorno.')}</p>
      </Sheet>
    )
  }

  return (
    <Sheet title={entry ? tr('Modifica piatto') : tr('Proponi un piatto')} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <label>{tr('Piatto')}
          <input required maxLength={80} value={dish} onChange={(e) => setDish(e.target.value)} placeholder={tr('Es. Pasta al pesto')} />
        </label>
        <div className="row2">
          <label>{tr('Giorno')}
            <input type="date" required value={day} onChange={(e) => setDay(e.target.value)} />
          </label>
          <div className="field">{tr('Pasto')}
            <Segmented label={tr('Pasto')} value={meal} onChange={setMeal} options={[{ id: 'pranzo', label: tr('Pranzo') }, { id: 'cena', label: tr('Cena') }]} />
          </div>
        </div>
        <label>{tr('Note (facoltative)')}
          <input maxLength={200} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={tr('Es. senza cipolla per Marco')} />
        </label>
        <ErrorNote text={err} />
        <button className="btn primary" disabled={busy}>{busy ? tr('Salvo…') : tr('Salva')}</button>
        {entry && <button type="button" className="btn ghost small" onClick={remove}>{tr('Togli dal menu')}</button>}
      </form>
    </Sheet>
  )
}
