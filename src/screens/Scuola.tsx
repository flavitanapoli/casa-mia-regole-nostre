import { useMemo, useState } from 'react'
import { GraduationCap, BookOpen, Backpack, ClipboardCheck, PenLine, Plus } from 'lucide-react'
import { supabase, errorText } from '../lib/supabase'
import { useFamily, useLive } from '../lib/family'
import { daysFromToday, today, shortDate } from '../lib/dates'
import type { AgendaItem, Paperwork } from '../lib/types'
import { Card, Empty, ErrorNote, Segmented, Sheet } from '../components/ui'
import { AgendaRow } from '../components/AgendaRow'
import { PaperworkRow } from '../components/PaperworkRow'
import { tr } from '../lib/i18n'

type SchoolKind = 'verifica' | 'studio' | 'materiale'

/**
 * Scuola: verifiche, piano di studio leggero, materiale da portare, cose da firmare.
 * Niente voti, per scelta: l'app serve a organizzarsi, non a controllare.
 */
export function Scuola() {
  const { me, members, family, isParent } = useFamily()
  const teens = members.filter((m) => m.role === 'teen')
  const [selected, setSelected] = useState<string>(isParent ? (teens[0]?.id ?? '') : me.id)
  const [adding, setAdding] = useState<SchoolKind | null>(null)
  const agenda = useLive<AgendaItem>('agenda_items', family.id, [{ column: 'day' }, { column: 'at_time' }])
  const paper = useLive<Paperwork>('paperwork', family.id, [{ column: 'due_on' }])
  const who = isParent ? selected : me.id
  const kid = members.find((m) => m.id === who)

  const mine = useMemo(() => agenda.rows.filter((i) => i.concerns_member_id === who), [agenda.rows, who])
  const tests = mine.filter((i) => i.kind === 'verifica' && !i.done && daysFromToday(i.day) >= -1)
  const study = mine.filter((i) => i.kind === 'studio' && (!i.done || i.day === today()) && daysFromToday(i.day) <= 7)
  const bring = mine.filter((i) => i.kind === 'materiale' && !i.done && daysFromToday(i.day) >= 0 && daysFromToday(i.day) <= 7)
  const papers = paper.rows.filter((p) => p.concerns_member_id === who && !p.done_at)

  if (isParent && teens.length === 0) {
    return (
      <div className="screen">
        <h1 className="title-row"><GraduationCap size={26} /> {tr('Scuola')}</h1>
        <Empty>{tr('Qui vedrai verifiche, studio e materiale dei ragazzi. Prima invitali da Famiglia (tocca il nome della famiglia in alto).')}</Empty>
      </div>
    )
  }

  return (
    <div className="screen">
      <div className="screen-head">
        <h1><GraduationCap size={26} /> {tr('Scuola')}</h1>
        {isParent && teens.length > 1 && (
          <Segmented label={tr('Di chi')} value={selected} onChange={setSelected}
            options={teens.map((t) => ({ id: t.id, label: t.display_name }))} />
        )}
      </div>
      <p className="muted small">
        {isParent ? tr('Le cose di scuola di {0}. ', kid?.display_name ?? '') : tr('Le tue cose di scuola: le vedi tu e i tuoi genitori, non i fratelli. ')}
        {tr('Niente voti, per scelta: qui ci si organizza, non si fanno pagelle.')}
      </p>

      <div className="grid">
        <Card title={tr('Verifiche e interrogazioni')} icon={<ClipboardCheck size={20} />}
          action={<AddBtn onClick={() => setAdding('verifica')} label={tr('Aggiungi verifica')} />}>
          {agenda.loading ? <Empty>{tr('Carico…')}</Empty>
            : tests.length === 0 ? <Empty>{tr('Nessuna verifica in vista.')}</Empty>
            : tests.map((i) => <AgendaRow key={i.id} item={i} showCountdown />)}
        </Card>

        <Card title={tr('Da studiare')} icon={<BookOpen size={20} />}
          action={<AddBtn onClick={() => setAdding('studio')} label={tr('Aggiungi da studiare')} />}>
          {study.length === 0 ? <Empty>{tr('Piano di studio libero. Piccoli pezzi, un giorno alla volta.')}</Empty>
            : study.map((i) => <AgendaRow key={i.id} item={i} showCountdown={i.day !== today()} />)}
          {tests.length > 0 && study.length === 0 && (
            <p className="muted small">{tr('Suggerimento: dividi la verifica di')}{' '}{shortDate(tests[0].day)} {tr('in 2 o 3 sessioni brevi nei giorni prima.')}</p>
          )}
        </Card>

        <Card title={tr('Da portare')} icon={<Backpack size={20} />}
          action={<AddBtn onClick={() => setAdding('materiale')} label={tr('Aggiungi da portare')} />}>
          {bring.length === 0 ? <Empty>{tr('Zaino a posto: niente di speciale da portare.')}</Empty>
            : bring.map((i) => <AgendaRow key={i.id} item={i} showCountdown />)}
        </Card>

        <Card title={tr('Da firmare o pagare')} icon={<PenLine size={20} />}>
          {papers.length === 0 ? <Empty>{tr('Nessuna firma o pagamento in sospeso.')}</Empty>
            : papers.map((p) => <PaperworkRow key={p.id} p={p} />)}
          {isParent && <p className="muted small">{tr('Si aggiungono da Oggi con il pulsante Aggiungi.')}</p>}
        </Card>
      </div>

      {adding && who && <SchoolSheet kind={adding} memberId={who} onClose={() => setAdding(null)} />}
    </div>
  )
}

function AddBtn({ onClick, label }: { onClick: () => void; label: string }) {
  return <button className="btn small add-btn" onClick={onClick} aria-label={label}><Plus size={16} /> {tr('Aggiungi')}</button>
}

const PLACEHOLDER: Record<SchoolKind, string> = {
  verifica: tr('Es. Verifica sulle equazioni'),
  studio: tr('Es. Ripassare capitolo 3'),
  materiale: tr('Es. Compasso e squadra'),
}

function SchoolSheet({ kind: initial, memberId, onClose }: { kind: SchoolKind; memberId: string; onClose: () => void }) {
  const [kind, setKind] = useState<SchoolKind>(initial)
  const [title, setTitle] = useState('')
  const [subject, setSubject] = useState('')
  const [day, setDay] = useState(today())
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setErr(null)
    const { error } = await supabase.from('agenda_items').insert({
      title: title.trim(), kind, day, subject: subject.trim() || null, concerns_member_id: memberId,
    })
    setBusy(false)
    if (error) setErr(errorText(error)); else onClose()
  }

  return (
    <Sheet title={tr('Aggiungi per la scuola')} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <Segmented label={tr('Tipo')} value={kind} onChange={setKind} options={[
          { id: 'verifica', label: tr('Verifica') }, { id: 'studio', label: tr('Da studiare') }, { id: 'materiale', label: tr('Da portare') },
        ]} />
        <label>{tr('Materia (facoltativa)')}
          <input maxLength={60} value={subject} onChange={(e) => setSubject(e.target.value)} placeholder={tr('Es. Matematica')} />
        </label>
        <label>{tr('Cosa')}
          <input required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={PLACEHOLDER[kind]} />
        </label>
        <label>{kind === 'materiale' ? tr('Per quale giorno') : kind === 'studio' ? tr('Quando studiarlo') : tr('Giorno della verifica')}
          <input type="date" required value={day} onChange={(e) => setDay(e.target.value)} />
        </label>
        <ErrorNote text={err} />
        <button className="btn primary" disabled={busy}>{busy ? tr('Salvo…') : tr('Aggiungi')}</button>
      </form>
    </Sheet>
  )
}
