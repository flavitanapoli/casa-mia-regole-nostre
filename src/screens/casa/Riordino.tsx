import { useEffect, useMemo, useState } from 'react'
import { Check, Pencil, Play, Plus, Square, Timer, Trophy, X } from 'lucide-react'
import { supabase, errorText } from '../../lib/supabase'
import { useFamily, useLive } from '../../lib/family'
import { addDays, iso, parseDay, shortDate, today } from '../../lib/dates'
import { assignee } from '../../lib/rotation'
import { mmss } from '../../lib/money'
import type { TidyRun, TidyTask } from '../../lib/types'
import { Card, Empty, ErrorNote, Who } from '../../components/ui'
import { RespIcon } from './icons'
import { RespSheet } from './Responsabilita'
import { tr } from '../../lib/i18n'

const TEMPLATES: { title: string; icon: string; frequency: TidyTask['frequency'] }[] = [
  { title: tr('Cucina in ordine dopo cena'), icon: 'piatti', frequency: 'giornaliera' },
  { title: tr('Salotto in ordine'), icon: 'casa', frequency: 'giornaliera' },
  { title: tr('Bagno veloce'), icon: 'bagno', frequency: 'settimanale' },
  { title: tr('Piegare il bucato'), icon: 'bucato', frequency: 'settimanale' },
]

/**
 * Riordino lampo: lo stesso compito gira tra i ragazzi. Si fa partire il timer,
 * lo si ferma, e il tempo entra in classifica solo quando un genitore conferma che è fatto bene.
 * Il tempo lo misura il server: dal telefono non si può barare.
 */
export function Riordino() {
  const { family, isParent } = useFamily()
  const tasks = useLive<TidyTask>('tidy_tasks', family.id, [{ column: 'created_at' }])
  const runs = useLive<TidyRun>('tidy_runs', family.id, [{ column: 'started_at', ascending: false }])
  const [editing, setEditing] = useState<TidyTask | 'new' | null>(null)
  const active = tasks.rows.filter((t) => t.active)
  const pending = runs.rows.filter((r) => r.status === 'in_attesa')

  return (
    <>
      <p className="muted small">
        {tr('Come funziona: chi ha il turno preme')}{' '}<b>{tr('Via')}</b>{tr(', riordina, preme')}{' '}<b>{tr('Finito')}</b>{tr('. Il tempo conta solo quando un genitore controlla e conferma che è fatto bene.')}
      </p>

      {isParent && pending.length > 0 && (
        <Card title={tr('Da controllare')} icon={<Check size={20} />} className="card-accent">
          {pending.map((r) => <PendingRow key={r.id} run={r} task={tasks.rows.find((t) => t.id === r.task_id)} />)}
        </Card>
      )}

      {tasks.loading ? <Empty>{tr('Carico…')}</Empty> : active.length === 0 ? (
        <div className="empty-art">
          <img src="/illustrazioni/riordino.webp" alt="" width={720} height={276} />
          <p>{isParent ? tr('Ancora nessun compito lampo. Creane uno qui sotto: per esempio «Cucina in ordine dopo cena».') : tr('I tuoi genitori non hanno ancora creato i compiti del riordino lampo.')}</p>
        </div>
      ) : active.map((t) => (
        <TaskCard key={t.id} task={t} runs={runs.rows.filter((r) => r.task_id === t.id)} onEdit={() => setEditing(t)} />
      ))}

      {isParent && <button className="btn primary center" onClick={() => setEditing('new')}><Plus size={18} /> {tr('Nuovo compito lampo')}</button>}
      {editing && (
        <RespSheet r={editing === 'new' ? null : editing} table="tidy_tasks" templates={TEMPLATES}
          titleNew={tr('Nuovo compito lampo')} onClose={() => setEditing(null)} />
      )}
    </>
  )
}

function PendingRow({ run, task }: { run: TidyRun; task?: TidyTask }) {
  const { memberById } = useFamily()
  const [err, setErr] = useState<string | null>(null)
  async function decide(status: 'confermato' | 'respinto') {
    setErr(null)
    const { error } = await supabase.from('tidy_runs').update({ status }).eq('id', run.id)
    if (error) setErr(errorText(error))
  }
  return (
    <div className="row">
      <span className="row-text">
        <span className="row-title">{task?.title ?? tr('Compito')}: {mmss(run.seconds ?? 0)}</span>
        <span className="row-meta"><Who member={memberById(run.member_id)} /> {tr('· è fatto bene?')}</span>
        <ErrorNote text={err} />
      </span>
      <span className="row-side">
        <button className="btn small primary" onClick={() => decide('confermato')}><Check size={16} /> {tr('Sì')}</button>
        <button className="btn small ghost" onClick={() => decide('respinto')}><X size={16} /> {tr('Da rifare')}</button>
      </span>
    </div>
  )
}

function TaskCard({ task, runs, onEdit }: { task: TidyTask; runs: TidyRun[]; onEdit: () => void }) {
  const { me, isParent, memberById } = useFamily()
  const t = today()
  const turn = memberById(assignee(task, t))
  const nextDay = task.frequency === 'giornaliera' ? iso(addDays(parseDay(t), 1)) : iso(addDays(parseDay(t), 7))
  const next = memberById(assignee(task, nextDay))
  const mine = turn?.id === me.id
  const running = runs.find((r) => r.status === 'in_corso' && r.member_id === me.id)
  const waiting = runs.find((r) => r.status === 'in_attesa' && r.member_id === me.id)
  const confirmed = runs.filter((r) => r.status === 'confermato')

  const board = useMemo(() => {
    const by = new Map<string, number[]>()
    for (const r of confirmed) by.set(r.member_id, [...(by.get(r.member_id) ?? []), r.seconds ?? 0])
    return [...by.entries()].map(([id, times]) => ({ id, best: Math.min(...times), times }))
      .sort((a, b) => a.best - b.best)
  }, [confirmed])

  return (
    <section className="card resp" style={{ borderTopColor: turn?.color ?? 'var(--line)' }}>
      <header className="card-head">
        <h2><RespIcon id={task.icon} /><span>{task.title}</span></h2>
        {isParent && <button className="icon-btn subtle" onClick={onEdit} aria-label={`Modifica ${task.title}`}><Pencil size={18} /></button>}
      </header>
      {turn ? (
        <p className="resp-turn">{task.frequency === 'giornaliera' ? tr('Oggi') : tr('Questa settimana')}: <Who member={turn} label={mine ? 'tu' : turn.display_name} /></p>
      ) : <p className="muted">{tr('Nessuno in rotazione.')}</p>}
      {next && next.id !== turn?.id && <p className="muted small">{tr('Poi tocca a')}{' '}{next.id === me.id ? 'te' : next.display_name}</p>}

      {mine && <Stopwatch task={task} running={running} waiting={waiting} />}

      <div className="board">
        <h3><Trophy size={16} aria-hidden /> {tr('Classifica di questo compito')}</h3>
        {board.length === 0 ? <p className="muted small">{tr('Ancora nessun tempo confermato.')}</p> : (
          <ol>
            {board.map((b, i) => (
              <li key={b.id}>
                <details>
                  <summary>
                    <span className="board-pos">{i + 1}</span>
                    <Who member={memberById(b.id)} />
                    <b>{mmss(b.best)}</b>
                    <span className="muted small">{tr('miglior tempo ·')}{' '}{b.times.length === 1 ? tr('1 volta') : tr('{0} volte', b.times.length)}</span>
                  </summary>
                  <p className="muted small">{tr('Storico:')}{' '}{confirmed.filter((r) => r.member_id === b.id).slice(0, 10)
                    .map((r) => `${mmss(r.seconds ?? 0)} (${shortDate(iso(new Date(r.started_at)))})`).join(', ')}</p>
                </details>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  )
}

function Stopwatch({ task, running, waiting }: { task: TidyTask; running?: TidyRun; waiting?: TidyRun }) {
  const [now, setNow] = useState(Date.now())
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(id)
  }, [running])

  async function start() {
    setBusy(true); setErr(null)
    const { error } = await supabase.from('tidy_runs').insert({ task_id: task.id })
    setBusy(false)
    if (error) setErr(errorText(error))
  }
  async function stop() {
    if (!running) return
    setBusy(true); setErr(null)
    const { error } = await supabase.from('tidy_runs').update({ status: 'in_attesa' }).eq('id', running.id)
    setBusy(false)
    if (error) setErr(errorText(error))
  }
  async function cancel() {
    if (running && window.confirm(tr('Annullare questo tentativo?'))) await supabase.from('tidy_runs').delete().eq('id', running.id)
  }

  return (
    <div className="stopwatch">
      {running ? (
        <>
          <p className="stopwatch-time" aria-live="off"><Timer size={22} aria-hidden /> {mmss((now - new Date(running.started_at).getTime()) / 1000)}</p>
          <div className="actions">
            <button className="btn primary big-btn" onClick={stop} disabled={busy}><Square size={18} /> {tr('Finito')}</button>
            <button className="btn ghost small" onClick={cancel}>{tr('Annulla')}</button>
          </div>
        </>
      ) : waiting ? (
        <p className="pill pill-soon">{tr('Fatto in')}{' '}{mmss(waiting.seconds ?? 0)}{tr(': aspetta che un genitore controlli')}</p>
      ) : (
        <button className="btn primary big-btn" onClick={start} disabled={busy}><Play size={18} /> {tr('Via! Parte il tempo')}</button>
      )}
      <ErrorNote text={err} />
    </div>
  )
}
