import { useState } from 'react'
import { ScrollText, MessageCircle, History, Pencil, Plus, Archive } from 'lucide-react'
import { useSections } from '../lib/sections'
import { supabase, errorText } from '../lib/supabase'
import { useFamily, useLive } from '../lib/family'
import { hoursLeft, shortDate, daysFromToday } from '../lib/dates'
import type { Agreement, AgreementVersion, Proposal } from '../lib/types'
import { Card, Empty, ErrorNote, Sheet, Who } from '../components/ui'
import { useParentArea } from '../components/ParentArea'
import { tr } from '../lib/i18n'

export function Accordi() {
  const { family, isParent } = useFamily()
  // Le proposte dei ragazzi ("Parliamone") sono una sezione a parte, spenta di partenza: il codice resta, si vede solo se accesa.
  const talkOn = useSections().has('parliamone')
  const agreements = useLive<Agreement>('agreements', family.id, [{ column: 'created_at' }])
  const proposals = useLive<Proposal>('agreement_proposals', family.id, [{ column: 'created_at', ascending: false }])
  const { requireUnlock } = useParentArea()
  const [editing, setEditing] = useState<Agreement | 'new' | null>(null)
  const [talk, setTalk] = useState<Agreement | 'new' | null>(null)
  const [history, setHistory] = useState<Agreement | null>(null)
  const [showArchived, setShowArchived] = useState(false)

  const active = agreements.rows.filter((a) => a.status === 'attivo')
  const archived = agreements.rows.filter((a) => a.status === 'archiviato')
  const open = talkOn ? proposals.rows.filter((p) => p.status === 'aperta') : []

  async function edit(a: Agreement | 'new') {
    if (await requireUnlock()) setEditing(a)
  }

  return (
    <div className="screen">
      <header className="screen-head">
        <h1><ScrollText size={26} /> {tr('Regole della casa')}</h1>
        {isParent
          ? <button className="btn primary" onClick={() => edit('new')}><Plus size={18} /> {tr('Nuova regola')}</button>
          : talkOn && <button className="btn" onClick={() => setTalk('new')}><MessageCircle size={18} /> {tr('Proponi una regola')}</button>}
      </header>
      <p className="muted">{tr('Le regole di casa, scritte in un posto solo così nessuno può dire «non lo sapevo». Se ne parla a voce, insieme: qui si scrive solo quello che avete deciso.')}</p>

      {open.length > 0 && (
        <Card title={isParent ? tr('Proposte da rispondere') : tr('Le tue proposte in attesa')} icon={<MessageCircle size={20} />} className="card-accent">
          {open.map((p) => <ProposalRow key={p.id} p={p} agreements={agreements.rows} />)}
        </Card>
      )}

      {agreements.loading ? <Empty>{tr('Carico…')}</Empty> : active.length === 0 ? (
        <div className="empty-art">
          <img src="/illustrazioni/bacheca.webp" alt="" width={720} height={449} />
          <p>{isParent ? tr('Ancora nessuna regola. Parlatene insieme, a voce, poi scrivetela qui: si può partire da un esempio.') : tr('Ancora nessuna regola scritta.')}</p>
          {isParent && <button className="btn primary" onClick={() => edit('new')}><Plus size={18} /> {tr('Scrivi la prima regola')}</button>}
        </div>
      ) : (
        <div className="grid">
          {active.map((a) => (
            <AgreementCard key={a.id} a={a}
              onEdit={isParent ? () => edit(a) : undefined}
              onTalk={talkOn ? () => setTalk(a) : undefined}
              onHistory={a.version > 1 ? () => setHistory(a) : undefined} />
          ))}
        </div>
      )}

      {talkOn && !isParent && proposals.rows.filter((p) => p.status !== 'aperta').length > 0 && (
        <Card title={tr('Risposte ricevute')}>
          {proposals.rows.filter((p) => p.status !== 'aperta').map((p) => <ProposalRow key={p.id} p={p} agreements={agreements.rows} />)}
        </Card>
      )}

      {archived.length > 0 && (
        <button className="link center" onClick={() => setShowArchived(!showArchived)}>
          {showArchived ? tr('Nascondi le regole archiviate ({0})', archived.length) : tr('Mostra le regole archiviate ({0})', archived.length)}
        </button>
      )}
      {showArchived && <div className="grid">{archived.map((a) => <AgreementCard key={a.id} a={a} onHistory={() => setHistory(a)} />)}</div>}

      {editing && <AgreementForm a={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {talk && <TalkForm a={talk === 'new' ? null : talk} onClose={() => setTalk(null)} />}
      {history && <HistorySheet a={history} onClose={() => setHistory(null)} />}
    </div>
  )
}

function AgreementCard({ a, onEdit, onTalk, onHistory }: { a: Agreement; onEdit?: () => void; onTalk?: () => void; onHistory?: () => void }) {
  const { memberById, isParent } = useFamily()
  const review = a.review_on ? daysFromToday(a.review_on) : null
  return (
    <article className={`card agreement ${a.status === 'archiviato' ? 'archived' : ''}`}>
      <header className="card-head">
        <h2>{a.title}</h2>
        {a.review_on && <span className={`pill ${review != null && review <= 7 ? 'pill-soon' : 'pill-calm'}`}>{tr('revisione')}{' '}{shortDate(a.review_on)}</span>}
      </header>
      <p className="muted small"><Who member={memberById(a.concerns_member_id)} label={a.concerns_member_id ? `Per ${memberById(a.concerns_member_id)?.display_name}` : tr('Vale per tutti')} /></p>
      {a.what && <p>{a.what}</p>}
      {a.why && <p className="muted"><b>{tr('Perché:')}</b> {a.why}</p>}
      {a.consequences && <p><b>{tr('Se non va:')}</b> {a.consequences}</p>}
      <div className="actions">
        {onTalk && a.status === 'attivo' && !isParent && <button className="btn small" onClick={onTalk}><MessageCircle size={16} /> {tr('Proponi un cambio')}</button>}
        {onEdit && <button className="btn small ghost" onClick={onEdit}><Pencil size={16} /> {tr('Modifica')}</button>}
        {onHistory && <button className="btn small ghost" onClick={onHistory}><History size={16} /> {tr('Storico')}</button>}
      </div>
    </article>
  )
}

const EXAMPLES = [
  { title: tr('Telefono fuori dalla camera di notte'), what: tr('Dalle 22:30 il telefono si ricarica in cucina, fino alla mattina.'), why: tr('Si dorme meglio e la mattina si parte più sereni.') },
  { title: tr('Rientro il sabato sera'), what: tr('Il sabato si rientra entro mezzanotte. Se si fa tardi, un messaggio prima delle 23:30.'), why: tr('Per stare tranquilli, non per controllare.') },
  { title: tr('Telefoni a tavola'), what: tr('A pranzo e a cena i telefoni stanno nel cestino, anche quelli dei genitori.'), why: tr('È l’unico momento in cui siamo tutti insieme.') },
  { title: tr('Videogiochi nei giorni di scuola'), what: tr('Dal lunedì al venerdì si gioca dopo i compiti, al massimo un’ora e mezza.'), why: tr('Prima il dovere, poi il gioco: senza discussioni ogni sera.') },
]

function AgreementForm({ a, onClose }: { a: Agreement | null; onClose: () => void }) {
  const { members } = useFamily()
  const [f, setF] = useState({
    title: a?.title ?? '', what: a?.what ?? '', why: a?.why ?? '', consequences: a?.consequences ?? '',
    review_on: a?.review_on ?? '', concerns_member_id: a?.concerns_member_id ?? '',
  })
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value })

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setErr(null)
    const row = { ...f, review_on: f.review_on || null, concerns_member_id: f.concerns_member_id || null }
    const { error } = a
      ? await supabase.from('agreements').update(row).eq('id', a.id)
      : await supabase.from('agreements').insert(row)
    setBusy(false)
    if (error) setErr(errorText(error)); else onClose()
  }
  async function archive() {
    if (!a) return
    const { error } = await supabase.from('agreements').update({ status: a.status === 'attivo' ? 'archiviato' : 'attivo' }).eq('id', a.id)
    if (error) setErr(errorText(error)); else onClose()
  }

  return (
    <Sheet title={a ? tr('Modifica regola') : tr('Nuova regola')} onClose={onClose}>
      {!a && !f.title && (
        <div className="templates">
          <p className="muted small">{tr('Non sai da dove partire? Tocca un esempio e cambialo come volete voi.')}</p>
          <div className="chips">
            {EXAMPLES.map((x) => <button key={x.title} type="button" className="chip" onClick={() => setF({ ...f, ...x })}>{x.title}</button>)}
          </div>
        </div>
      )}
      <form className="form" onSubmit={save}>
        <label>{tr('Titolo')}<input required maxLength={120} value={f.title} onChange={set('title')} placeholder={tr('Es. Telefono fuori dalla camera di notte')} /></label>
        <label>{tr('La regola')}<textarea maxLength={1000} rows={3} value={f.what} onChange={set('what')} placeholder={tr('Cosa avete deciso, in parole semplici')} /></label>
        <label>{tr('Perché (facoltativo)')}<textarea maxLength={1000} rows={2} value={f.why} onChange={set('why')} placeholder={tr('Il motivo, detto senza prediche')} /></label>
        <label>{tr('Per chi')}
          <select value={f.concerns_member_id} onChange={set('concerns_member_id')}>
            <option value="">{tr('Tutti')}</option>
            {members.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}
          </select>
        </label>
        <ErrorNote text={err} />
        <button className="btn primary" disabled={busy}>{busy ? tr('Salvo…') : tr('Salva')}</button>
        {a && <button type="button" className="btn ghost" onClick={archive}><Archive size={16} /> {a.status === 'attivo' ? tr('Archivia') : tr('Riattiva')}</button>}
        {a && <p className="muted small">{tr('Le versioni precedenti restano nello storico.')}</p>}
      </form>
    </Sheet>
  )
}

function TalkForm({ a, onClose }: { a: Agreement | null; onClose: () => void }) {
  const [body, setBody] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function send(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setErr(null)
    const { error } = await supabase.from('agreement_proposals').insert({ agreement_id: a?.id ?? null, body })
    setBusy(false)
    if (error) setErr(errorText(error)); else onClose()
  }
  return (
    <Sheet title={tr('Parliamone')} onClose={onClose}>
      <form className="form" onSubmit={send}>
        <p className="muted">{a ? <>{tr('Proponi una revisione di')}{' '}<b>{a.title}</b>.</> : tr('Proponi un nuovo accordo.')} {tr('I tuoi genitori rispondono entro 24 ore: niente discussioni sul momento.')}</p>
        <label>{tr('La tua proposta')}
          <textarea required maxLength={1000} rows={4} value={body} onChange={(e) => setBody(e.target.value)}
            placeholder={tr('Cosa vorresti cambiare, e perché secondo te funzionerebbe')} />
        </label>
        <ErrorNote text={err} />
        <button className="btn primary" disabled={busy}>{busy ? tr('Invio…') : tr('Invia la proposta')}</button>
      </form>
    </Sheet>
  )
}

const STATUS_LABEL: Record<Proposal['status'], string> = {
  aperta: tr('in attesa'), accettata: 'accettata', rifiutata: tr('non per ora'), parliamone_a_voce: tr('ne parliamo a voce'),
}

function ProposalRow({ p, agreements }: { p: Proposal; agreements: Agreement[] }) {
  const { memberById, isParent } = useFamily()
  const [answering, setAnswering] = useState(false)
  const a = agreements.find((x) => x.id === p.agreement_id)
  const h = hoursLeft(p.respond_by)
  return (
    <div className="proposal">
      <p className="row-meta">
        <Who member={memberById(p.proposed_by)} /> · {a ? `su "${a.title}"` : tr('nuovo accordo')}
        {p.status === 'aperta'
          ? <span className={`pill ${h < 0 ? 'pill-late' : h < 6 ? 'pill-urgent' : 'pill-calm'}`}>{h < 0 ? tr('risposta in ritardo') : tr('risposta entro {0} ore', h)}</span>
          : <span className="pill pill-calm">{STATUS_LABEL[p.status]}</span>}
      </p>
      <blockquote>{p.body}</blockquote>
      {p.response && <p><b>{tr('Risposta:')}</b> {p.response}</p>}
      {isParent && p.status === 'aperta' && (answering
        ? <AnswerForm p={p} onDone={() => setAnswering(false)} />
        : <button className="btn small" onClick={() => setAnswering(true)}>{tr('Rispondi')}</button>)}
    </div>
  )
}

function AnswerForm({ p, onDone }: { p: Proposal; onDone: () => void }) {
  const [response, setResponse] = useState('')
  const [err, setErr] = useState<string | null>(null)
  async function answer(status: Proposal['status']) {
    const { error } = await supabase.from('agreement_proposals').update({ status, response: response || null }).eq('id', p.id)
    if (error) setErr(errorText(error)); else onDone()
  }
  return (
    <div className="form">
      <textarea aria-label={tr('Risposta')} maxLength={1000} rows={2} value={response} onChange={(e) => setResponse(e.target.value)} placeholder={tr('Due righe di risposta, con calma')} />
      <ErrorNote text={err} />
      <div className="actions">
        <button className="btn small primary" onClick={() => answer('accettata')}>{tr('Accetto')}</button>
        <button className="btn small" onClick={() => answer('parliamone_a_voce')}>{tr('Ne parliamo a voce')}</button>
        <button className="btn small ghost" onClick={() => answer('rifiutata')}>{tr('Non per ora')}</button>
      </div>
      <p className="muted small">{tr('Se accetti, ricordati di aggiornare l\'accordo: la nuova versione finisce nello storico.')}</p>
    </div>
  )
}

function HistorySheet({ a, onClose }: { a: Agreement; onClose: () => void }) {
  const { family } = useFamily()
  const versions = useLive<AgreementVersion>('agreement_versions', family.id, [{ column: 'version', ascending: false }])
  const mine = versions.rows.filter((v) => v.agreement_id === a.id)
  return (
    <Sheet title={`Storico: ${a.title}`} onClose={onClose}>
      <div className="history">
        <article className="version current"><h3>{tr('Versione')}{' '}{a.version} {tr('(attuale)')}</h3><p>{a.what}</p></article>
        {mine.map((v) => (
          <article key={v.id} className="version">
            <h3>{tr('Versione')}{' '}{v.version} {tr('· fino al')}{' '}{new Date(v.changed_at).toLocaleDateString('it-IT')}</h3>
            <p><b>{v.snapshot.title}</b></p>
            {v.snapshot.what && <p>{tr('Cosa:')}{' '}{v.snapshot.what}</p>}
            {v.snapshot.why && <p>{tr('Perché:')}{' '}{v.snapshot.why}</p>}
            {v.snapshot.consequences && <p>{tr('Se non va:')}{' '}{v.snapshot.consequences}</p>}
          </article>
        ))}
        {!versions.loading && mine.length === 0 && <Empty>{tr('Nessuna versione precedente.')}</Empty>}
      </div>
    </Sheet>
  )
}
