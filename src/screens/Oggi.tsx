import { useMemo, useState } from 'react'
import { Sun, Hourglass, Brain, CalendarCheck, Sparkles, X, House, Utensils } from 'lucide-react'
import { useFamily, useLive } from '../lib/family'
import { daysFromToday, longDate, today, euro } from '../lib/dates'
import type { AgendaItem, MenuEntry, Paperwork, Responsibility, ResponsibilityDone } from '../lib/types'
import { assignee, periodStart } from '../lib/rotation'
import { RespIcon } from './casa/icons'
import type { Tab } from '../App'
import type { CasaView } from './Casa'
import type { ExtraJob, TidyRun } from '../lib/types'
import { mmss } from '../lib/money'
import { write } from '../lib/offline'
import { useSections } from '../lib/sections'
import { Card, Empty } from '../components/ui'
import { AgendaRow } from '../components/AgendaRow'
import { APP_PROMISE } from '../config'
import { PaperworkRow } from '../components/PaperworkRow'

type Go = (tab: Tab, view?: CasaView) => void

export function Oggi({ go }: { go: Go }) {
  const { me, family, isParent, memberById } = useFamily()
  const agenda = useLive<AgendaItem>('agenda_items', family.id, [{ column: 'day' }, { column: 'at_time' }])
  const paper = useLive<Paperwork>('paperwork', family.id, [{ column: 'due_on' }])
  const t = today()
  const { has, showKind } = useSections()
  const rows = useMemo(() => agenda.rows.filter((i) => showKind(i.kind)), [agenda.rows, showKind])

  const todayItems = useMemo(() => rows.filter((i) => i.day === t), [rows, t])
  const upcoming = useMemo(() => rows.filter((i) => {
    const n = daysFromToday(i.day)
    return i.kind !== 'impegno' && !i.done && n >= 1 && n <= 14
  }), [rows])
  const overdue = useMemo(() => rows.filter((i) => i.kind !== 'impegno' && !i.done && daysFromToday(i.day) < 0), [rows])
  const openPaper = paper.rows.filter((p) => !p.done_at)
  const runs = useLive<TidyRun>('tidy_runs', family.id)
  const jobs = useLive<ExtraJob>('extra_jobs', family.id)
  const toCheck = isParent && has('riordino') ? runs.rows.filter((r) => r.status === 'in_attesa') : []
  const jobsToDecide = isParent && has('lavoretti') ? jobs.rows.filter((j) => j.status === 'proposto' || j.status === 'fatto') : []
  const loadDecisions = openPaper.length + overdue.length + toCheck.length + jobsToDecide.length

  return (
    <div className="screen">
      <header className="hello">
        <p className="muted">{longDate(t)}</p>
        <h1>Ciao {me.display_name}</h1>
      </header>

      <Welcome isParent={isParent} has={has} />

      {isParent && (
        <Card title="Da decidere, firmare o pagare" icon={<Brain size={20} />} className="card-accent">
          <p className="big">{loadDecisions === 0 ? 'Niente' : loadDecisions === 1 ? '1 cosa' : `${loadDecisions} cose`}</p>
          <p className="muted">{loadDecisions === 0 ? 'Il resto è già assegnato. Respira.' : 'Solo quello che serve a te. Il resto è già assegnato.'}</p>
          {openPaper.map((p) => <PaperworkRow key={p.id} p={p} />)}
          {overdue.map((i) => <AgendaRow key={i.id} item={i} showCountdown />)}
          {toCheck.map((r) => (
            <button key={r.id} className="row row-btn" onClick={() => go('casa', 'riordino')}>
              <span className="row-text"><span className="row-title">Controlla il riordino di {memberById(r.member_id)?.display_name}</span>
                <span className="row-meta">fatto in {mmss(r.seconds ?? 0)}: è fatto bene?</span></span>
              <span className="pill pill-soon">da confermare</span>
            </button>
          ))}
          {jobsToDecide.map((j) => (
            <button key={j.id} className="row row-btn" onClick={() => go('soldi')}>
              <span className="row-text"><span className="row-title">{j.status === 'proposto' ? 'Lavoretto proposto' : 'Lavoretto da pagare'}: {j.title}</span>
                <span className="row-meta">{memberById(j.member_id)?.display_name} · {euro(j.amount_cents)}</span></span>
              <span className="pill pill-soon">{j.status === 'proposto' ? 'da decidere' : 'da pagare'}</span>
            </button>
          ))}
        </Card>
      )}

      {!isParent && openPaper.length > 0 && (
        <Card title="Da firmare o pagare per te" icon={<CalendarCheck size={20} />}>
          <p className="muted small">Ci pensano i tuoi genitori: qui vedi a che punto sono.</p>
          {openPaper.map((p) => <PaperworkRow key={p.id} p={p} />)}
        </Card>
      )}

      <AtHome go={go} />

      <div className="grid">
        <Card title="Oggi" icon={<Sun size={20} />}>
          {agenda.loading ? <Empty>Carico…</Empty>
            : todayItems.length === 0 ? <Empty>Oggi niente in agenda.</Empty>
            : todayItems.map((i) => <AgendaRow key={i.id} item={i} />)}
        </Card>
        <Card title="Scadenze vicine" icon={<Hourglass size={20} />}>
          {upcoming.length === 0 ? <Empty>Nessuna scadenza nei prossimi 14 giorni.</Empty>
            : upcoming.map((i) => <AgendaRow key={i.id} item={i} showCountdown />)}
          {!isParent && overdue.map((i) => <AgendaRow key={i.id} item={i} showCountdown />)}
        </Card>
      </div>
    </div>
  )
}

function Welcome({ isParent, has }: { isParent: boolean; has: ReturnType<typeof useSections>['has'] }) {
  const [show, setShow] = useState(() => localStorage.getItem('welcome') === '1' || localStorage.getItem('welcome') === null)
  if (!show) return null
  const close = () => { localStorage.setItem('welcome', '0'); setShow(false) }
  return (
    <Card title="Da dove iniziare" icon={<Sparkles size={20} />} className="card-accent"
      action={<button className="icon-btn subtle" onClick={close} aria-label="Chiudi i suggerimenti"><X size={18} /></button>}>
      {isParent ? (
        <ol className="tips">
          <li>Tocca <b>Aggiungi</b> in basso e inserisci la prima scadenza, per esempio un'autorizzazione da firmare o una quota da pagare.</li>
          {has('turni') && <li>In <b>Casa</b> crea i turni (lavastoviglie, spazzatura…): girano da soli, senza discussioni su a chi tocca.</li>}
          {has('spesa') && <li>In <b>Casa › Spesa</b> aggiungi cosa manca: lo vedono tutti in tempo reale.</li>}
          {has('soldi') && <li>In <b>Soldi</b> imposti la paghetta{has('lavoretti') ? ' e vedi i lavoretti proposti dai ragazzi' : ''}.</li>}
          <li>Toccando il <b>nome della famiglia</b> in alto trovi inviti, impostazioni e la scelta di cosa usare.</li>
        </ol>
      ) : (
        <ol className="tips">
          <li>In <b>Oggi</b> vedi cosa c'è oggi e cosa tocca a te: quando hai fatto, premi <b>Fatto</b>.</li>
          {has('scuola') && <li>In <b>Scuola</b> segna verifiche, cosa studiare e cosa portare: lo vedono solo i tuoi genitori, non i fratelli.</li>}
          {has('menu') && <li>In <b>Casa › Menu</b> proponi i piatti e metti il cuore a quelli che ti piacciono.</li>}
          {has('regole') && <li>In <b>Regole</b> trovi le regole di casa.{has('parliamone') ? ' Se una non ti convince, usa «Proponi un cambio»: ti rispondono entro 24 ore.' : ' Se una non ti convince, parlatene a voce.'}</li>}
        </ol>
      )}
      <p className="promise">{APP_PROMISE}</p>
      <button className="btn small ghost" onClick={close}>Ho capito</button>
    </Card>
  )
}

/** "A casa oggi": i miei turni ancora da fare e cosa c'è per cena. */
function AtHome({ go }: { go: Go }) {
  const { me, family, memberById } = useFamily()
  const resp = useLive<Responsibility>('responsibilities', family.id)
  const done = useLive<ResponsibilityDone>('responsibility_done', family.id)
  const menu = useLive<MenuEntry>('menu_entries', family.id)
  const t = today()
  const { has } = useSections()
  const mine = resp.rows.filter((r) => has('turni') && r.active && assignee(r, t) === me.id
    && !done.rows.some((d) => d.responsibility_id === r.id && d.period_start === periodStart(r, t)))
  const dinner = has('menu') ? menu.rows.find((m) => m.day === t && m.meal === 'cena') : undefined
  const [justDone, setJustDone] = useState<string[]>([])
  async function markDone(r: Responsibility) {
    setJustDone((x) => [...x, r.id])
    const { error } = await write({ kind: 'insert', table: 'responsibility_done', values: { responsibility_id: r.id, period_start: periodStart(r, t) } })
    if (error) setJustDone((x) => x.filter((id) => id !== r.id))
  }
  if (resp.loading || (mine.length === 0 && !dinner && justDone.length === 0)) return null
  return (
    <Card title="A casa oggi" icon={<House size={20} />}>
      {mine.filter((r) => !justDone.includes(r.id)).map((r) => (
        <div key={r.id} className="row">
          <button className="row-main row-btn-plain" onClick={() => go('casa', 'turni')}><RespIcon id={r.icon} /><span className="row-text"><span className="row-title">{r.title}</span><span className="row-meta">tocca a te</span></span></button>
          <button className="btn small primary" onClick={() => markDone(r)}>Fatto</button>
        </div>
      ))}
      {justDone.length > 0 && <p className="muted small">Segnato come fatto. Bravo/a!</p>}
      {dinner && (
        <button className="row row-btn" onClick={() => go('casa', 'menu')}>
          <span className="row-main"><Utensils size={22} aria-hidden /><span className="row-text"><span className="row-title">Stasera: {dinner.dish}</span>
            {memberById(dinner.created_by) && <span className="row-meta">proposto da {dinner.created_by === me.id ? "te" : memberById(dinner.created_by)!.display_name}</span>}</span></span>
        </button>
      )}
    </Card>
  )
}
