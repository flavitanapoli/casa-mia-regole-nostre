import { useMemo } from 'react'
import { Sun, Hourglass, Brain, CalendarCheck } from 'lucide-react'
import { useFamily, useLive } from '../lib/family'
import { daysFromToday, longDate, today } from '../lib/dates'
import type { AgendaItem, Paperwork } from '../lib/types'
import { Card, Empty } from '../components/ui'
import { AgendaRow } from '../components/AgendaRow'
import { PaperworkRow } from '../components/PaperworkRow'

export function Oggi() {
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
