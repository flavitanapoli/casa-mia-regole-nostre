import { useState } from 'react'
import { Handshake, MessageCircle, History, Pencil, Plus, Archive } from 'lucide-react'
import { supabase, errorText } from '../lib/supabase'
import { useFamily, useLive } from '../lib/family'
import { hoursLeft, shortDate, daysFromToday } from '../lib/dates'
import type { Agreement, AgreementVersion, Proposal } from '../lib/types'
import { Card, Empty, ErrorNote, Sheet, Who } from '../components/ui'
import { useParentArea } from '../components/ParentArea'

export function Accordi() {
  const { family, isParent } = useFamily()
  const agreements = useLive<Agreement>('agreements', family.id, [{ column: 'created_at' }])
  const proposals = useLive<Proposal>('agreement_proposals', family.id, [{ column: 'created_at', ascending: false }])
  const { requireUnlock } = useParentArea()
  const [editing, setEditing] = useState<Agreement | 'new' | null>(null)
  const [talk, setTalk] = useState<Agreement | 'new' | null>(null)
  const [history, setHistory] = useState<Agreement | null>(null)
  const [showArchived, setShowArchived] = useState(false)

  const active = agreements.rows.filter((a) => a.status === 'attivo')
  const archived = agreements.rows.filter((a) => a.status === 'archiviato')
  const open = proposals.rows.filter((p) => p.status === 'aperta')

  async function edit(a: Agreement | 'new') {
    if (await requireUnlock()) setEditing(a)
  }

  return (
    <div className="screen">
      <header className="screen-head">
        <h1><Handshake size={26} /> Accordi</h1>
        {isParent
          ? <button className="btn primary" onClick={() => edit('new')}><Plus size={18} /> Nuovo accordo</button>
          : <button className="btn" onClick={() => setTalk('new')}><MessageCircle size={18} /> Proponi un accordo</button>}
      </header>
      <p className="muted">Cosa, perché e cosa succede se non va. Ogni accordo ha una data in cui lo si rivede insieme: le libertà crescono con la fiducia.</p>

      {open.length > 0 && (
        <Card title={isParent ? 'Proposte da rispondere' : 'Le tue proposte in attesa'} icon={<MessageCircle size={20} />} className="card-accent">
          {open.map((p) => <ProposalRow key={p.id} p={p} agreements={agreements.rows} />)}
        </Card>
      )}

      {agreements.loading ? <Empty>Carico…</Empty> : active.length === 0 ? (
        <div className="empty-art">
          <img src="/illustrazioni/bacheca.webp" alt="" width={720} height={449} />
          <p>{isParent ? 'Ancora nessun accordo. Parlatene insieme, a voce, poi salvatelo qui: si parte anche da un esempio.' : 'Ancora nessun accordo. Se hai un\u2019idea, premi «Proponi un accordo» qui sopra.'}</p>
          {isParent && <button className="btn primary" onClick={() => edit('new')}><Plus size={18} /> Scrivi il primo accordo</button>}
        </div>
      ) : (
        <div className="grid">
          {active.map((a) => (
            <AgreementCard key={a.id} a={a}
              onEdit={isParent ? () => edit(a) : undefined}
              onTalk={() => setTalk(a)}
              onHistory={a.version > 1 ? () => setHistory(a) : undefined} />
          ))}
        </div>
      )}

      {!isParent && proposals.rows.filter((p) => p.status !== 'aperta').length > 0 && (
        <Card title="Risposte ricevute">
          {proposals.rows.filter((p) => p.status !== 'aperta').map((p) => <ProposalRow key={p.id} p={p} agreements={agreements.rows} />)}
        </Card>
      )}

      {archived.length > 0 && (
        <button className="link center" onClick={() => setShowArchived(!showArchived)}>
          {showArchived ? 'Nascondi' : 'Mostra'} accordi archiviati ({archived.length})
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
        {a.review_on && <span className={`pill ${review != null && review <= 7 ? 'pill-soon' : 'pill-calm'}`}>revisione {shortDate(a.review_on)}</span>}
      </header>
      <p className="muted small"><Who member={memberById(a.concerns_member_id)} label={a.concerns_member_id ? `Per ${memberById(a.concerns_member_id)?.display_name}` : 'Vale per tutti'} /> · versione {a.version}</p>
      {a.what && <p><b>Cosa:</b> {a.what}</p>}
      {a.why && <p><b>Perché:</b> {a.why}</p>}
      {a.consequences && <p><b>Se non va:</b> {a.consequences}</p>}
      <div className="actions">
        {onTalk && a.status === 'attivo' && !isParent && <button className="btn small" onClick={onTalk}><MessageCircle size={16} /> Parliamone</button>}
        {onEdit && <button className="btn small ghost" onClick={onEdit}><Pencil size={16} /> Modifica</button>}
        {onHistory && <button className="btn small ghost" onClick={onHistory}><History size={16} /> Storico</button>}
      </div>
    </article>
  )
}

const EXAMPLES = [
  { title: 'Telefono fuori dalla camera di notte', what: 'Dalle 22:30 il telefono si ricarica in cucina, fino alla mattina.', why: 'Si dorme meglio e la mattina si parte più sereni.', consequences: 'Se salta, la sera dopo il telefono va in cucina alle 21:30.' },
  { title: 'Rientro il sabato sera', what: 'Il sabato si rientra entro mezzanotte. Se si fa tardi, un messaggio prima delle 23:30.', why: 'Per stare tranquilli, non per controllare.', consequences: 'Se manca il messaggio, il sabato dopo si rientra alle 23.' },
  { title: 'Videogiochi nei giorni di scuola', what: 'Dal lunedì al venerdì si gioca dopo i compiti, al massimo un\u2019ora e mezza.', why: 'Prima il dovere, poi il gioco: senza discussioni ogni sera.', consequences: 'Se si sfora, il giorno dopo niente videogiochi.' },
  { title: 'Telefoni a tavola', what: 'A pranzo e a cena i telefoni stanno nel cestino, anche quelli dei genitori.', why: 'È l\u2019unico momento in cui siamo tutti insieme.', consequences: 'Chi lo usa sparecchia da solo.' },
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
    <Sheet title={a ? 'Modifica accordo' : 'Nuovo accordo'} onClose={onClose}>
      {!a && !f.title && (
        <div className="templates">
          <p className="muted small">Non sai da dove partire? Tocca un esempio e cambialo come volete voi.</p>
          <div className="chips">
            {EXAMPLES.map((x) => <button key={x.title} type="button" className="chip" onClick={() => setF({ ...f, ...x })}>{x.title}</button>)}
          </div>
        </div>
      )}
      <form className="form" onSubmit={save}>
        <label>Titolo<input required maxLength={120} value={f.title} onChange={set('title')} placeholder="Es. Telefono fuori dalla camera di notte" /></label>
        <label>Cosa<textarea maxLength={1000} rows={2} value={f.what} onChange={set('what')} placeholder="Cosa abbiamo deciso, in concreto" /></label>
        <label>Perché<textarea maxLength={1000} rows={2} value={f.why} onChange={set('why')} placeholder="Il motivo, detto senza prediche" /></label>
        <label>Se non va<textarea maxLength={1000} rows={2} value={f.consequences} onChange={set('consequences')} placeholder="Conseguenza proporzionata e già concordata" /></label>
        <div className="row2">
          <label>Per chi
            <select value={f.concerns_member_id} onChange={set('concerns_member_id')}>
              <option value="">Tutti</option>
              {members.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}
            </select>
          </label>
          <label>Da rivedere il<input type="date" value={f.review_on} onChange={set('review_on')} /></label>
        </div>
        <ErrorNote text={err} />
        <button className="btn primary" disabled={busy}>{busy ? 'Salvo…' : 'Salva'}</button>
        {a && <button type="button" className="btn ghost" onClick={archive}><Archive size={16} /> {a.status === 'attivo' ? 'Archivia' : 'Riattiva'}</button>}
        {a && <p className="muted small">Ogni modifica crea una nuova versione: lo storico resta visibile a chi riguarda l'accordo.</p>}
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
    <Sheet title="Parliamone" onClose={onClose}>
      <form className="form" onSubmit={send}>
        <p className="muted">{a ? <>Proponi una revisione di <b>{a.title}</b>.</> : 'Proponi un nuovo accordo.'} I tuoi genitori rispondono entro 24 ore: niente discussioni sul momento.</p>
        <label>La tua proposta
          <textarea required maxLength={1000} rows={4} value={body} onChange={(e) => setBody(e.target.value)}
            placeholder="Cosa vorresti cambiare, e perché secondo te funzionerebbe" />
        </label>
        <ErrorNote text={err} />
        <button className="btn primary" disabled={busy}>{busy ? 'Invio…' : 'Invia la proposta'}</button>
      </form>
    </Sheet>
  )
}

const STATUS_LABEL: Record<Proposal['status'], string> = {
  aperta: 'in attesa', accettata: 'accettata', rifiutata: 'non per ora', parliamone_a_voce: 'ne parliamo a voce',
}

function ProposalRow({ p, agreements }: { p: Proposal; agreements: Agreement[] }) {
  const { memberById, isParent } = useFamily()
  const [answering, setAnswering] = useState(false)
  const a = agreements.find((x) => x.id === p.agreement_id)
  const h = hoursLeft(p.respond_by)
  return (
    <div className="proposal">
      <p className="row-meta">
        <Who member={memberById(p.proposed_by)} /> · {a ? `su "${a.title}"` : 'nuovo accordo'}
        {p.status === 'aperta'
          ? <span className={`pill ${h < 0 ? 'pill-late' : h < 6 ? 'pill-urgent' : 'pill-calm'}`}>{h < 0 ? 'risposta in ritardo' : `risposta entro ${h} ore`}</span>
          : <span className="pill pill-calm">{STATUS_LABEL[p.status]}</span>}
      </p>
      <blockquote>{p.body}</blockquote>
      {p.response && <p><b>Risposta:</b> {p.response}</p>}
      {isParent && p.status === 'aperta' && (answering
        ? <AnswerForm p={p} onDone={() => setAnswering(false)} />
        : <button className="btn small" onClick={() => setAnswering(true)}>Rispondi</button>)}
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
      <textarea aria-label="Risposta" maxLength={1000} rows={2} value={response} onChange={(e) => setResponse(e.target.value)} placeholder="Due righe di risposta, con calma" />
      <ErrorNote text={err} />
      <div className="actions">
        <button className="btn small primary" onClick={() => answer('accettata')}>Accetto</button>
        <button className="btn small" onClick={() => answer('parliamone_a_voce')}>Ne parliamo a voce</button>
        <button className="btn small ghost" onClick={() => answer('rifiutata')}>Non per ora</button>
      </div>
      <p className="muted small">Se accetti, ricordati di aggiornare l'accordo: la nuova versione finisce nello storico.</p>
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
        <article className="version current"><h3>Versione {a.version} (attuale)</h3><p>{a.what}</p></article>
        {mine.map((v) => (
          <article key={v.id} className="version">
            <h3>Versione {v.version} · fino al {new Date(v.changed_at).toLocaleDateString('it-IT')}</h3>
            <p><b>{v.snapshot.title}</b></p>
            {v.snapshot.what && <p>Cosa: {v.snapshot.what}</p>}
            {v.snapshot.why && <p>Perché: {v.snapshot.why}</p>}
            {v.snapshot.consequences && <p>Se non va: {v.snapshot.consequences}</p>}
          </article>
        ))}
        {!versions.loading && mine.length === 0 && <Empty>Nessuna versione precedente.</Empty>}
      </div>
    </Sheet>
  )
}
