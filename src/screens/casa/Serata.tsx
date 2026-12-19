import { useState } from 'react'
import { PartyPopper, Film, Music, Wallet, Utensils, Pencil, Archive } from 'lucide-react'
import { supabase, errorText } from '../../lib/supabase'
import { useFamily, useLive } from '../../lib/family'
import { euro, longDate, shortDate, today, countdown, exampleAmount, getCurrency } from '../../lib/dates'
import { nextSunday, teenOfWeek } from '../../lib/rotation'
import type { ThemeNight, ThemeVote } from '../../lib/types'
import { Card, Empty, ErrorNote, Sheet, Who } from '../../components/ui'
import { tr } from '../../lib/i18n'

const IDEAS = [tr('Messico'), tr('Giappone'), tr('Anni 80'), tr('Pic-nic in salotto'), tr('Notte degli Oscar'), tr('Street food'), tr('Cena al buio'), tr('Grecia')]

/** Serata a tema della domenica, organizzata a turno da un ragazzo, con archivio e voti. */
export function Serata() {
  const { family, members, me, isParent, memberById } = useFamily()
  const nights = useLive<ThemeNight>('theme_nights', family.id, [{ column: 'night_on', ascending: false }])
  const votes = useLive<ThemeVote>('theme_votes', family.id)
  const [editing, setEditing] = useState<{ night?: ThemeNight; date: string; organizer?: string } | null>(null)
  const t = today()
  const sunday = nextSunday(t)
  const upcoming = nights.rows.filter((n) => n.night_on >= t).sort((a, b) => a.night_on.localeCompare(b.night_on))
  const past = nights.rows.filter((n) => n.night_on < t)
  const turn = teenOfWeek(members, sunday, 1)
  const hasSunday = upcoming.some((n) => n.night_on === sunday)
  const canOrganize = isParent || turn?.id === me.id

  return (
    <>
      <p className="muted small">{tr('Una domenica sera tutti insieme, organizzata a turno: tema, menu, budget, musica, film. Poi si vota.')}</p>

      {!hasSunday && (
        <Card title={`Domenica ${shortDate(sunday)}`} icon={<PartyPopper size={20} />} className="card-accent">
          {turn ? <p>{tr('Organizza:')}{' '}<Who member={turn} label={turn.id === me.id ? 'tu!' : turn.display_name} /></p>
            : <p className="muted">{tr('Quando ci saranno i ragazzi in famiglia, organizzeranno a turno.')}</p>}
          {canOrganize && (
            <>
              <p className="muted small">{tr('Idee:')}{' '}{IDEAS.slice(0, 5).join(', ')}…</p>
              <button className="btn primary" onClick={() => setEditing({ date: sunday, organizer: turn?.id ?? me.id })}>{tr('Organizza la serata')}</button>
            </>
          )}
        </Card>
      )}

      {upcoming.map((n) => (
        <NightCard key={n.id} n={n} onEdit={() => setEditing({ night: n, date: n.night_on })} />
      ))}

      <Card title={tr('Archivio delle serate')} icon={<Archive size={20} />}>
        {past.length === 0 ? <Empty>{tr('Ancora nessuna serata passata. Dopo la prima, qui trovate il tema e i voti di tutti.')}</Empty>
          : past.map((n) => {
            const vs = votes.rows.filter((v) => v.night_id === n.id)
            const avg = vs.length ? vs.reduce((s, v) => s + v.stars, 0) / vs.length : null
            return (
              <details key={n.id} className="night-past">
                <summary>
                  <span className="row-title">{n.theme}</span>
                  <span className="muted small">{shortDate(n.night_on)} · {memberById(n.organizer_member_id)?.display_name ?? '—'}</span>
                  {avg != null && <span className="pill pill-calm">{avg.toFixed(1).replace('.', ',')} {tr('su 5')}</span>}
                </summary>
                <NightDetails n={n} />
                <VoteBox n={n} votes={vs} />
              </details>
            )
          })}
      </Card>

      {editing && <NightSheet night={editing.night} date={editing.date} organizer={editing.organizer} onClose={() => setEditing(null)} />}
    </>
  )
}

function NightCard({ n, onEdit }: { n: ThemeNight; onEdit: () => void }) {
  const { me, isParent, memberById } = useFamily()
  const org = memberById(n.organizer_member_id)
  const canEdit = isParent || n.organizer_member_id === me.id
  const c = countdown(n.night_on)
  return (
    <Card title={n.theme} icon={<PartyPopper size={20} />} className="card-accent"
      action={canEdit && <button className="icon-btn subtle" onClick={onEdit} aria-label={tr('Modifica la serata')}><Pencil size={18} /></button>}>
      <p className="row-meta"><span className={`pill pill-${c.tone}`}>{c.text}</span> {longDate(n.night_on)} {tr('· organizza')}{' '}<Who member={org} label={org ? (org.id === me.id ? 'tu' : org.display_name) : '—'} /></p>
      <NightDetails n={n} />
    </Card>
  )
}

function NightDetails({ n }: { n: ThemeNight }) {
  const isLink = /^https:\/\/\S+$/.test(n.playlist.trim())
  return (
    <ul className="night-details">
      {n.menu && <li><Utensils size={16} aria-hidden /> <span><b>{tr('Menu:')}</b> {n.menu}</span></li>}
      {n.budget_cents != null && <li><Wallet size={16} aria-hidden /> <span><b>{tr('Budget:')}</b> {euro(n.budget_cents)}</span></li>}
      {n.playlist && <li><Music size={16} aria-hidden /> <span><b>{tr('Musica:')}</b> {isLink
        ? <a href={n.playlist.trim()} target="_blank" rel="noopener noreferrer">{tr('apri la playlist')}</a> : n.playlist}</span></li>}
      {n.film && <li><Film size={16} aria-hidden /> <span><b>{tr('Film:')}</b> {n.film}</span></li>}
      {n.notes && <li><span className="note">{n.notes}</span></li>}
    </ul>
  )
}

function VoteBox({ n, votes }: { n: ThemeNight; votes: ThemeVote[] }) {
  const { me, memberById } = useFamily()
  const mine = votes.find((v) => v.member_id === me.id)
  const [err, setErr] = useState<string | null>(null)
  async function vote(stars: number) {
    setErr(null)
    const { error } = mine
      ? await supabase.from('theme_votes').update({ stars }).match({ night_id: n.id, member_id: me.id })
      : await supabase.from('theme_votes').insert({ night_id: n.id, stars })
    if (error) setErr(errorText(error))
  }
  return (
    <div className="vote">
      <div className="field">{tr('Il tuo voto')}
        <div className="score" role="radiogroup" aria-label={tr('Voto da 1 a 5')}>
          {[1, 2, 3, 4, 5].map((s) => (
            <button key={s} role="radio" aria-checked={mine?.stars === s} className={mine?.stars === s ? 'on' : ''} onClick={() => vote(s)}>{s}</button>
          ))}
        </div>
      </div>
      <ErrorNote text={err} />
      {votes.length > 0 && (
        <p className="muted small">{votes.map((v) => `${memberById(v.member_id)?.display_name ?? '—'} ${v.stars}`).join(' · ')}</p>
      )}
    </div>
  )
}

function NightSheet({ night, date, organizer, onClose }: { night?: ThemeNight; date: string; organizer?: string; onClose: () => void }) {
  const { members, isParent } = useFamily()
  const [theme, setTheme] = useState(night?.theme ?? '')
  const [day, setDay] = useState(night?.night_on ?? date)
  const [org, setOrg] = useState(night?.organizer_member_id ?? organizer ?? '')
  const [menu, setMenu] = useState(night?.menu ?? '')
  const [budget, setBudget] = useState(night?.budget_cents != null ? String(night.budget_cents / 100).replace('.', ',') : '')
  const [playlist, setPlaylist] = useState(night?.playlist ?? '')
  const [film, setFilm] = useState(night?.film ?? '')
  const [notes, setNotes] = useState(night?.notes ?? '')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setErr(null)
    const cents = budget.trim() ? Math.round(Number(budget.replace(',', '.')) * 100) : null
    if (cents != null && (Number.isNaN(cents) || cents < 0 || cents > (getCurrency() === 'ARS' ? 100000000 : 100000))) { setErr(getCurrency() === 'ARS' ? tr('Budget non valido (massimo 1.000.000 €).') : tr('Budget non valido (massimo 1.000 €).')); return }
    setBusy(true)
    const row: Partial<ThemeNight> = { theme: theme.trim(), menu, budget_cents: cents, playlist: playlist.trim(), film, notes }
    if (isParent || !night) { row.night_on = day; row.organizer_member_id = org || null }
    const { error } = night
      ? await supabase.from('theme_nights').update(row).eq('id', night.id)
      : await supabase.from('theme_nights').insert(row)
    setBusy(false)
    if (error) setErr(error.code === '23505' ? tr('Per quel giorno c\'è già una serata.') : errorText(error)); else onClose()
  }
  async function remove() {
    if (night && window.confirm(tr('Eliminare la serata "{0}" con i suoi voti?', night.theme))) {
      await supabase.from('theme_nights').delete().eq('id', night.id)
      onClose()
    }
  }

  return (
    <Sheet title={night ? tr('Modifica serata') : tr('Organizza la serata')} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <label>{tr('Tema')}
          <input required maxLength={80} value={theme} onChange={(e) => setTheme(e.target.value)} placeholder={tr('Es. Messico')} list="idee-serata" />
          <datalist id="idee-serata">{IDEAS.map((i) => <option key={i} value={i} />)}</datalist>
        </label>
        {isParent && (
          <div className="row2">
            <label>{tr('Giorno')}
              <input type="date" required value={day} onChange={(e) => setDay(e.target.value)} />
            </label>
            <label>{tr('Organizza')}
              <select value={org} onChange={(e) => setOrg(e.target.value)}>
                <option value="">{tr('Nessuno')}</option>
                {members.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}
              </select>
            </label>
          </div>
        )}
        <label>{tr('Menu')}
          <textarea maxLength={400} rows={2} value={menu} onChange={(e) => setMenu(e.target.value)} placeholder={tr('Es. tacos, guacamole, churros')} />
        </label>
        <label>{tr('Budget € (facoltativo)')}
          <input inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder={exampleAmount(30)} />
        </label>
        <label>{tr('Musica: titolo o link della playlist')}
          <input maxLength={300} value={playlist} onChange={(e) => setPlaylist(e.target.value)} placeholder="https://…" />
        </label>
        <label>{tr('Film')}
          <input maxLength={120} value={film} onChange={(e) => setFilm(e.target.value)} />
        </label>
        <label>{tr('Note')}
          <textarea maxLength={500} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={tr('Es. dress code: sombrero facoltativo')} />
        </label>
        <ErrorNote text={err} />
        <button className="btn primary" disabled={busy}>{busy ? tr('Salvo…') : tr('Salva')}</button>
        {night && isParent && <button type="button" className="btn ghost small" onClick={remove}>{tr('Elimina la serata')}</button>}
      </form>
    </Sheet>
  )
}
