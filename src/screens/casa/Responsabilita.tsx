import { useState } from 'react'
import { Check, Pencil, Plus, Undo2 } from 'lucide-react'
import { supabase, errorText } from '../../lib/supabase'
import { write } from '../../lib/offline'
import { useFamily, useLive } from '../../lib/family'
import { addDays, iso, parseDay, shortDate, today } from '../../lib/dates'
import { assignee, periodStart } from '../../lib/rotation'
import type { Responsibility, ResponsibilityDone } from '../../lib/types'
import { Card, Empty, ErrorNote, Segmented, Sheet, Who } from '../../components/ui'
import { RESP_ICONS, RespIcon } from './icons'
import { tr } from '../../lib/i18n'

const TEMPLATES: { title: string; icon: string; frequency: Responsibility['frequency'] }[] = [
  { title: tr('Lavastoviglie'), icon: 'piatti', frequency: 'giornaliera' },
  { title: tr('Apparecchiare e sparecchiare'), icon: 'tavola', frequency: 'giornaliera' },
  { title: tr('Portare giù la spazzatura'), icon: 'spazzatura', frequency: 'settimanale' },
  { title: tr('Bagno'), icon: 'bagno', frequency: 'settimanale' },
  { title: tr('Stendere e piegare il bucato'), icon: 'bucato', frequency: 'settimanale' },
  { title: tr('Animali'), icon: 'animali', frequency: 'settimanale' },
]

export function Responsabilita() {
  const { family, isParent } = useFamily()
  const list = useLive<Responsibility>('responsibilities', family.id, [{ column: 'created_at' }])
  const done = useLive<ResponsibilityDone>('responsibility_done', family.id, [{ column: 'period_start', ascending: false }])
  const [editing, setEditing] = useState<Responsibility | 'new' | null>(null)
  const active = list.rows.filter((r) => r.active)
  const archived = list.rows.filter((r) => !r.active)

  return (
    <>
      <p className="muted small">
        {tr('Ogni compito è una carta con il suo turno. Il turno gira da solo: nessuno deve ricordarlo, nessuno deve discutere di chi tocca.')}
      </p>
      {list.loading ? <Empty>{tr('Carico…')}</Empty> : active.length === 0 ? (
        <Card>
          <Empty>{isParent ? tr('Ancora nessuna responsabilità. Crea la prima, bastano pochi secondi.') : tr('I tuoi genitori non hanno ancora creato le responsabilità di casa.')}</Empty>
        </Card>
      ) : (
        <div className="grid">
          {active.map((r) => (
            <RespCard key={r.id} r={r} done={done.rows.filter((d) => d.responsibility_id === r.id)} onEdit={() => setEditing(r)}
              onQueued={(d) => done.setRows((rows) => [d, ...rows])} />
          ))}
        </div>
      )}
      {isParent && (
        <button className="btn primary center" onClick={() => setEditing('new')}><Plus size={18} /> {tr('Nuovo turno di casa')}</button>
      )}
      {isParent && archived.length > 0 && (
        <Card title={tr('In pausa')}>
          {archived.map((r) => (
            <div className="row" key={r.id}>
              <span className="row-main"><RespIcon id={r.icon} /><span className="row-title">{r.title}</span></span>
              <button className="btn small ghost" onClick={() => supabase.from('responsibilities').update({ active: true }).eq('id', r.id)}>{tr('Riattiva')}</button>
            </div>
          ))}
        </Card>
      )}
      {editing && <RespSheet r={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  )
}

function RespCard({ r, done, onEdit, onQueued }: { r: Responsibility; done: ResponsibilityDone[]; onEdit: () => void; onQueued: (d: ResponsibilityDone) => void }) {
  const { me, isParent, memberById } = useFamily()
  const [err, setErr] = useState<string | null>(null)
  const t = today()
  const period = periodStart(r, t)
  const turn = memberById(assignee(r, t))
  const nextDay = r.frequency === 'giornaliera' ? iso(addDays(parseDay(t), 1)) : iso(addDays(parseDay(period), 7))
  const next = memberById(assignee(r, nextDay))
  const current = done.find((d) => d.period_start === period)
  const canMark = isParent || turn?.id === me.id
  const canUndo = current && (isParent || current.done_by === me.id)
  const isMine = turn?.id === me.id
  const history = done.filter((d) => d.period_start !== period).slice(0, 3)

  async function mark() {
    setErr(null)
    const { error, queued } = await write({ kind: 'insert', table: 'responsibility_done', values: { responsibility_id: r.id, period_start: period } })
    if (error) setErr(errorText({ message: error }))
    else if (queued) onQueued({ id: `tmp-${Date.now()}`, responsibility_id: r.id, period_start: period, member_id: turn?.id ?? null, done_by: me.id, done_at: new Date().toISOString() })
  }
  async function undo() {
    if (current && !current.id.startsWith('tmp-')) await supabase.from('responsibility_done').delete().eq('id', current.id)
  }

  return (
    <section className={`card resp ${isMine && !current ? 'resp-mine' : ''}`} style={{ borderTopColor: turn?.color ?? 'var(--line)' }}>
      <header className="card-head">
        <h2><RespIcon id={r.icon} /><span>{r.title}</span></h2>
        {isParent && <button className="icon-btn subtle" onClick={onEdit} aria-label={`Modifica ${r.title}`}><Pencil size={18} /></button>}
      </header>
      <p className="muted small">{r.frequency === 'giornaliera' ? tr('Ogni giorno') : tr('Ogni settimana')}</p>
      {turn ? (
        <p className="resp-turn">
          {r.frequency === 'giornaliera' ? tr('Oggi') : tr('Questa settimana')}: <Who member={turn} label={isMine ? 'tu' : turn.display_name} />
        </p>
      ) : <p className="muted">{tr('Nessuno in rotazione.')}</p>}
      {next && next.id !== turn?.id && <p className="muted small">{tr('Poi tocca a')}{' '}{next.id === me.id ? 'te' : next.display_name}</p>}
      <div className="actions">
        {current ? (
          <>
            <span className="pill pill-calm"><Check size={14} /> {tr('Fatto')}{memberById(current.done_by) && current.done_by !== current.member_id ? tr(' (segnato da {0})', memberById(current.done_by)!.display_name) : ''}</span>
            {canUndo && <button className="btn small ghost" onClick={undo}><Undo2 size={16} /> {tr('Annulla')}</button>}
          </>
        ) : canMark && turn ? (
          <button className="btn small primary" onClick={mark}><Check size={16} /> {tr('Fatto')}</button>
        ) : null}
      </div>
      <ErrorNote text={err} />
      {history.length > 0 && (
        <p className="muted small">
          {tr('Ultime volte:')}{' '}{history.map((h) => `${memberById(h.member_id)?.display_name ?? '—'} (${shortDate(h.period_start)})`).join(', ')}
        </p>
      )}
    </section>
  )
}

export function RespSheet({ r, onClose, table = 'responsibilities', templates = TEMPLATES, titleNew = tr('Nuovo turno di casa') }: {
  r: Responsibility | null; onClose: () => void; table?: string
  templates?: { title: string; icon: string; frequency: Responsibility['frequency'] }[]; titleNew?: string
}) {
  const { members } = useFamily()
  const [title, setTitle] = useState(r?.title ?? '')
  const [icon, setIcon] = useState(r?.icon ?? 'casa')
  const [frequency, setFrequency] = useState<Responsibility['frequency']>(r?.frequency ?? 'settimanale')
  const [rotation, setRotation] = useState<string[]>(r?.rotation ?? members.filter((m) => m.role === 'teen').map((m) => m.id))
  const [start, setStart] = useState(r?.rotation_start ?? today())
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const toggle = (id: string) => setRotation((rot) => rot.includes(id) ? rot.filter((x) => x !== id) : [...rot, id])
  const move = (i: number) => setRotation((rot) => { const c = [...rot]; [c[i - 1], c[i]] = [c[i], c[i - 1]]; return c })

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setErr(null)
    const row = { title: title.trim(), icon, frequency, rotation, rotation_start: start }
    const { error } = r
      ? await supabase.from(table).update(row).eq('id', r.id)
      : await supabase.from(table).insert(row)
    setBusy(false)
    if (error) setErr(errorText(error)); else onClose()
  }
  async function pause() {
    if (!r) return
    await supabase.from(table).update({ active: false }).eq('id', r.id)
    onClose()
  }
  async function remove() {
    if (r && window.confirm(tr('Eliminare "{0}" e il suo storico?', r.title))) {
      await supabase.from(table).delete().eq('id', r.id)
      onClose()
    }
  }

  return (
    <Sheet title={r ? `Modifica: ${r.title}` : titleNew} onClose={onClose}>
      <form className="form" onSubmit={save}>
        {!r && (
          <div className="chips" aria-label={tr('Idee veloci')}>
            {templates.map((t) => (
              <button type="button" key={t.title} className="chip"
                onClick={() => { setTitle(t.title); setIcon(t.icon); setFrequency(t.frequency) }}>{t.title}</button>
            ))}
          </div>
        )}
        <label>{tr('Cosa')}
          <input required maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tr('Es. Lavastoviglie')} />
        </label>
        <div className="field">{tr('Simbolo')}
          <div className="icon-pick" role="radiogroup" aria-label={tr('Simbolo')}>
            {RESP_ICONS.map((i) => (
              <button type="button" key={i.id} role="radio" aria-checked={icon === i.id} aria-label={i.label}
                className={icon === i.id ? 'on' : ''} onClick={() => setIcon(i.id)}><RespIcon id={i.id} /></button>
            ))}
          </div>
        </div>
        <div className="field">{tr('Ogni quanto cambia il turno')}
          <Segmented label={tr('Frequenza')} value={frequency} onChange={setFrequency}
            options={[{ id: 'giornaliera', label: tr('Ogni giorno') }, { id: 'settimanale', label: tr('Ogni settimana') }]} />
        </div>
        <div className="field">{tr('Chi fa parte del turno')}
          {members.map((m) => (
            <label className="check" key={m.id}>
              <input type="checkbox" checked={rotation.includes(m.id)} onChange={() => toggle(m.id)} />
              <Who member={m} />
            </label>
          ))}
        </div>
        {rotation.length > 1 && (
          <div className="field">{tr('Ordine dei turni')}
            <ol className="rotation">
              {rotation.map((id, i) => (
                <li key={id}>
                  <Who member={members.find((m) => m.id === id)} />
                  {i > 0 && <button type="button" className="link" onClick={() => move(i)}>{tr('sposta su')}</button>}
                </li>
              ))}
            </ol>
          </div>
        )}
        <label>{tr('Il primo turno parte da')}
          <input type="date" required value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <ErrorNote text={err} />
        <button className="btn primary" disabled={busy}>{busy ? tr('Salvo…') : tr('Salva')}</button>
        {r && (
          <div className="actions">
            <button type="button" className="btn ghost small" onClick={pause}>{tr('Metti in pausa')}</button>
            <button type="button" className="btn ghost small" onClick={remove}>{tr('Elimina')}</button>
          </div>
        )}
      </form>
    </Sheet>
  )
}
