import { useMemo, useState } from 'react'
import { Sun, Hourglass, Brain, CalendarCheck, Sparkles, X, House, Utensils } from 'lucide-react'
import { useFamily, useLive } from '../lib/family'
import { daysFromToday, longDate, today } from '../lib/dates'
import type { AgendaItem, MenuEntry, Paperwork, Responsibility, ResponsibilityDone } from '../lib/types'
import { assignee, periodStart } from '../lib/rotation'
import { RespIcon } from './casa/icons'
import { Card, Empty } from '../components/ui'
import { AgendaRow } from '../components/AgendaRow'
import { PaperworkRow } from '../components/PaperworkRow'

type Go = (tab: 'casa' | 'scuola') => void

export function Oggi({ go }: { go: Go }) {
  const { me, family, isParent } = useFamily()
  const agenda = useLive<AgendaItem>('agenda_items', family.id, [{ column: 'day' }, { column: 'at_time' }])
  const paper = useLive<Paperwork>('paperwork', family.id, [{ column: 'due_on' }])
  const t = today()

  const todayItems = useMemo(() => agenda.rows.filter((i) => i.day === t), [agenda.rows, t])
  const upcoming = useMemo(() => agenda.rows.filter((i) => {
    const n = daysFromToday(i.day)
    return i.kind !== 'impegno' && !i.done && n >= 1 && n <= 14
  }), [agenda.rows])
  const overdue = useMemo(() => agenda.rows.filter((i) => i.kind !== 'impegno' && !i.done && daysFromToday(i.day) < 0), [agenda.rows])
  const openPaper = paper.rows.filter((p) => !p.done_at)
  const loadDecisions = openPaper.length + overdue.length

  return (
    <div className="screen">
      <header className="hello">
        <p className="muted">{longDate(t)}</p>
        <h1>Ciao {me.display_name}</h1>
      </header>

      <Welcome isParent={isParent} />

      {isParent && (
        <Card title="Da decidere, firmare o pagare" icon={<Brain size={20} />} className="card-accent">
          <p className="big">{loadDecisions === 0 ? 'Niente' : loadDecisions === 1 ? '1 cosa' : `${loadDecisions} cose`}</p>
          <p className="muted">{loadDecisions === 0 ? 'Il resto è già assegnato. Respira.' : 'Solo quello che serve a te. Il resto è già assegnato.'}</p>
          {openPaper.map((p) => <PaperworkRow key={p.id} p={p} />)}
          {overdue.map((i) => <AgendaRow key={i.id} item={i} showCountdown />)}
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

function Welcome({ isParent }: { isParent: boolean }) {
  const [show, setShow] = useState(() => localStorage.getItem('welcome') === '1' || localStorage.getItem('welcome') === null)
  if (!show) return null
  const close = () => { localStorage.setItem('welcome', '0'); setShow(false) }
  return (
    <Card title="Da dove iniziare" icon={<Sparkles size={20} />} className="card-accent"
      action={<button className="icon-btn subtle" onClick={close} aria-label="Chiudi i suggerimenti"><X size={18} /></button>}>
      {isParent ? (
        <ol className="tips">
          <li>Tocca <b>Aggiungi</b> in basso e inserisci la prima scadenza, per esempio una verifica o un'autorizzazione da firmare.</li>
          <li>In <b>Casa</b> crea i turni (lavastoviglie, spazzatura…): girano da soli, senza discussioni su a chi tocca.</li>
          <li>In <b>Casa › Spesa</b> aggiungi cosa manca: lo vedono tutti in tempo reale.</li>
          <li>Toccando il <b>nome della famiglia</b> in alto trovi inviti e impostazioni.</li>
        </ol>
      ) : (
        <ol className="tips">
          <li>In <b>Scuola</b> segna verifiche, cosa studiare e cosa portare: lo vedono solo i tuoi genitori, non i fratelli.</li>
          <li>In <b>Casa › Menu</b> proponi i piatti e metti il cuore a quelli che ti piacciono.</li>
          <li>In <b>Accordi</b> trovi le regole di casa. Se una non ti convince, usa <b>Parliamone</b>: ti rispondono entro 24 ore.</li>
        </ol>
      )}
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
  const mine = resp.rows.filter((r) => r.active && assignee(r, t) === me.id
    && !done.rows.some((d) => d.responsibility_id === r.id && d.period_start === periodStart(r, t)))
  const dinner = menu.rows.find((m) => m.day === t && m.meal === 'cena')
  if (resp.loading || (mine.length === 0 && !dinner)) return null
  return (
    <Card title="A casa oggi" icon={<House size={20} />}>
      {mine.map((r) => (
        <button key={r.id} className="row row-btn" onClick={() => go('casa')}>
          <span className="row-main"><RespIcon id={r.icon} /><span className="row-title">{r.title}</span></span>
          <span className="pill pill-soon">tocca a te</span>
        </button>
      ))}
      {dinner && (
        <button className="row row-btn" onClick={() => go('casa')}>
          <span className="row-main"><Utensils size={22} aria-hidden /><span className="row-text"><span className="row-title">Stasera: {dinner.dish}</span>
            {memberById(dinner.created_by) && <span className="row-meta">proposto da {dinner.created_by === me.id ? "te" : memberById(dinner.created_by)!.display_name}</span>}</span></span>
        </button>
      )}
    </Card>
  )
}
