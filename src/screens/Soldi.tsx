import { useSections } from '../lib/sections'
import { useState } from 'react'
import { Wallet, Coins, Hammer, ArrowLeftRight, PiggyBank, PieChart, Plus, Check, Lock } from 'lucide-react'
import { supabase, errorText } from '../lib/supabase'
import { useFamily, useLive } from '../lib/family'
import { euro, shortDate, today, exampleAmount } from '../lib/dates'
import { toCents } from '../lib/money'
import type { Allowance, AllowancePayment, Budget, BudgetExpense, ExtraJob, Reimbursement, SavingsGoal } from '../lib/types'
import { Card, Empty, ErrorNote, Segmented, Sheet, Who } from '../components/ui'
import { useParentArea } from '../components/ParentArea'
import { tr } from '../lib/i18n'

const JOB_LABEL: Record<ExtraJob['status'], string> = {
  proposto: tr('proposto, da decidere'), concordato: tr('concordato'), fatto: tr('fatto, da pagare'), pagato: tr('pagato'), rifiutato: tr('non concordato'),
}

/**
 * Soldi: paghetta, lavoretti extra concordati, rimborsi tra noi, risparmi, budget di famiglia.
 * I ragazzi vedono solo i propri; il budget di famiglia lo vedono solo i genitori.
 */
export function Soldi() {
  const { me, members, family, isParent } = useFamily()
  const teens = members.filter((m) => m.role === 'teen')
  const [selected, setSelected] = useState<string>(teens[0]?.id ?? '')
  const who = isParent ? selected : me.id
  const jobs = useLive<ExtraJob>('extra_jobs', family.id, [{ column: 'created_at', ascending: false }])
  const reimb = useLive<Reimbursement>('reimbursements', family.id, [{ column: 'created_at', ascending: false }])

  const { has } = useSections()
  const jobsOn = has('lavoretti')
  const toDecide = !jobsOn ? [] : jobs.rows.filter((j) => j.status === 'proposto' || j.status === 'fatto')

  return (
    <div className="screen">
      <h1 className="title-row"><Wallet size={26} /> {tr('Soldi')}</h1>

      {isParent && toDecide.length > 0 && (
        <Card title={tr('Da decidere')} icon={<Check size={20} />} className="card-accent">
          {toDecide.map((j) => <JobRow key={j.id} job={j} showWho />)}
        </Card>
      )}

      {isParent && teens.length > 1 && (
        <Segmented label={tr('Di chi')} value={selected} onChange={setSelected} options={teens.map((t) => ({ id: t.id, label: t.display_name }))} />
      )}

      {who && (!isParent || teens.length > 0) ? (
        <div className="grid">
          <AllowanceCard memberId={who} />
          {jobsOn && <JobsCard memberId={who} jobs={jobs.rows.filter((j) => j.member_id === who && (!isParent || (j.status !== 'proposto' && j.status !== 'fatto')))} />}
          <SavingsCard memberId={who} />
        </div>
      ) : isParent ? <Empty>{tr('Paghetta e risparmi compaiono quando in famiglia ci sono dei ragazzi.')}</Empty> : null}

      <ReimbCard rows={reimb.rows} />
      {isParent && <BudgetCard />}
    </div>
  )
}

/* ---------- Paghetta ---------- */
function AllowanceCard({ memberId }: { memberId: string }) {
  const { family, isParent, memberById } = useFamily()
  const { requireUnlock } = useParentArea()
  const all = useLive<Allowance>('allowances', family.id)
  const pays = useLive<AllowancePayment>('allowance_payments', family.id, [{ column: 'paid_on', ascending: false }])
  const a = all.rows.find((r) => r.member_id === memberId)
  const mine = pays.rows.filter((p) => p.member_id === memberId).slice(0, 4)
  const [editing, setEditing] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const name = memberById(memberId)?.display_name

  async function edit() { if (await requireUnlock()) setEditing(true) }
  async function paid() {
    if (!a) return
    setErr(null)
    const { error } = await supabase.from('allowance_payments').insert({ member_id: memberId, amount_cents: a.amount_cents })
    if (error) setErr(errorText(error))
  }

  return (
    <Card title={tr('Paghetta')} icon={<Coins size={20} />}>
      {a ? <p className="big">{euro(a.amount_cents)} <span className="muted small">{a.frequency === 'settimanale' ? tr('a settimana') : tr('al mese')}</span></p>
        : <Empty>{isParent ? tr('Nessuna paghetta impostata per {0}.', name) : tr('Nessuna paghetta impostata.')}</Empty>}
      {a?.notes && <p className="muted small">{a.notes}</p>}
      {mine.length > 0 && <p className="muted small">{tr('Ultime date:')}{' '}{mine.map((p) => tr('{0} il {1}', euro(p.amount_cents), shortDate(p.paid_on))).join(', ')}</p>}
      {isParent && (
        <div className="actions">
          {a && <button className="btn small primary" onClick={paid}><Check size={16} /> {tr('Paghetta data oggi')}</button>}
          <button className="btn small ghost" onClick={edit}><Lock size={14} /> {a ? tr('Cambia') : tr('Imposta')}</button>
        </div>
      )}
      <ErrorNote text={err} />
      {editing && <AllowanceSheet memberId={memberId} current={a} onClose={() => setEditing(false)} />}
    </Card>
  )
}

function AllowanceSheet({ memberId, current, onClose }: { memberId: string; current?: Allowance; onClose: () => void }) {
  const [amount, setAmount] = useState(current ? String(current.amount_cents / 100).replace('.', ',') : '')
  const [freq, setFreq] = useState<Allowance['frequency']>(current?.frequency ?? 'settimanale')
  const [notes, setNotes] = useState(current?.notes ?? '')
  const [err, setErr] = useState<string | null>(null)
  async function save(e: React.FormEvent) {
    e.preventDefault()
    const cents = toCents(amount)
    if (cents == null || Number.isNaN(cents)) { setErr(tr('Scrivi una cifra, per esempio 10 oppure 7,50.')); return }
    const row = { member_id: memberId, amount_cents: cents, frequency: freq, notes: notes.trim() || null }
    const { error } = current
      ? await supabase.from('allowances').update(row).eq('id', current.id)
      : await supabase.from('allowances').insert(row)
    if (error) setErr(errorText(error)); else onClose()
  }
  async function remove() {
    if (current && window.confirm(tr('Togliere la paghetta?'))) { await supabase.from('allowances').delete().eq('id', current.id); onClose() }
  }
  return (
    <Sheet title={tr('Paghetta')} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <label>{tr('Quanto (€)')}<input inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={exampleAmount(10)} /></label>
        <div className="field">{tr('Ogni quanto')}
          <Segmented label={tr('Frequenza')} value={freq} onChange={setFreq} options={[{ id: 'settimanale', label: tr('Ogni settimana') }, { id: 'mensile', label: tr('Ogni mese') }]} />
        </div>
        <label>{tr('Note (facoltative)')}<input maxLength={200} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={tr('Es. comprende la ricarica del telefono')} /></label>
        <ErrorNote text={err} />
        <button className="btn primary">{tr('Salva')}</button>
        {current && <button type="button" className="btn ghost small" onClick={remove}>{tr('Togli la paghetta')}</button>}
      </form>
    </Sheet>
  )
}

/* ---------- Lavoretti ---------- */
function JobsCard({ memberId, jobs }: { memberId: string; jobs: ExtraJob[] }) {
  const { isParent, memberById } = useFamily()
  const [adding, setAdding] = useState(false)
  const recent = jobs.filter((j) => j.status !== 'pagato' && j.status !== 'rifiutato')
  const done = jobs.filter((j) => j.status === 'pagato').slice(0, 3)
  return (
    <Card title={tr('Lavoretti extra')} icon={<Hammer size={20} />}
      action={<button className="btn small add-btn" onClick={() => setAdding(true)} aria-label={tr('Nuovo lavoretto')}><Plus size={16} /> {tr('Aggiungi')}</button>}>
      <p className="muted small">{isParent ? tr('Lavori in più, pagati, decisi insieme prima di farli.') : tr('Vuoi guadagnare qualcosa? Proponi un lavoro in più e la cifra: se i tuoi genitori sono d\'accordo, lo fai e vieni pagato.')}</p>
      {recent.length === 0 ? <Empty>{isParent ? tr('Nessun lavoretto in corso per {0}.', memberById(memberId)?.display_name ?? '') : tr('Nessun lavoretto in corso.')}</Empty>
        : recent.map((j) => <JobRow key={j.id} job={j} />)}
      {done.length > 0 && <p className="muted small">{tr('Pagati di recente:')}{' '}{done.map((j) => `${j.title} (${euro(j.amount_cents)})`).join(', ')}</p>}
      {adding && <JobSheet memberId={memberId} onClose={() => setAdding(false)} />}
    </Card>
  )
}

function JobRow({ job, showWho = false }: { job: ExtraJob; showWho?: boolean }) {
  const { isParent, me, memberById } = useFamily()
  const [err, setErr] = useState<string | null>(null)
  async function set(status: ExtraJob['status']) {
    setErr(null)
    const { error } = await supabase.from('extra_jobs').update({ status }).eq('id', job.id)
    if (error) setErr(errorText(error))
  }
  const mine = job.member_id === me.id
  return (
    <div className="row">
      <span className="row-text">
        <span className="row-title">{job.title} · {euro(job.amount_cents)}</span>
        <span className="row-meta">{showWho && <Who member={memberById(job.member_id)} />}<span className="tag">{JOB_LABEL[job.status]}</span></span>
        <ErrorNote text={err} />
      </span>
      <span className="row-side">
        {isParent && job.status === 'proposto' && <>
          <button className="btn small primary" onClick={() => set('concordato')}>{tr('Va bene')}</button>
          <button className="btn small ghost" onClick={() => set('rifiutato')}>{tr('No')}</button>
        </>}
        {isParent && (job.status === 'fatto' || job.status === 'concordato') && <button className="btn small primary" onClick={() => set('pagato')}>{tr('Pagato')}</button>}
        {!isParent && mine && job.status === 'concordato' && <button className="btn small primary" onClick={() => set('fatto')}><Check size={16} /> {tr('Fatto')}</button>}
      </span>
    </div>
  )
}

function JobSheet({ memberId, onClose }: { memberId: string; onClose: () => void }) {
  const { isParent } = useFamily()
  const [title, setTitle] = useState('')
  const [amount, setAmount] = useState('')
  const [err, setErr] = useState<string | null>(null)
  async function save(e: React.FormEvent) {
    e.preventDefault()
    const cents = toCents(amount)
    if (cents == null || Number.isNaN(cents)) { setErr(tr('Scrivi una cifra, per esempio 5.')); return }
    const { error } = await supabase.from('extra_jobs').insert({ member_id: memberId, title: title.trim(), amount_cents: cents, status: isParent ? 'concordato' : 'proposto' })
    if (error) setErr(errorText(error)); else onClose()
  }
  return (
    <Sheet title={isParent ? tr('Offri un lavoretto') : tr('Proponi un lavoretto')} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <label>{tr('Che lavoro')}<input required maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tr('Es. Lavare la macchina')} /></label>
        <label>{tr('Per quanto (€)')}<input inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={exampleAmount(5)} /></label>
        <p className="muted small">{isParent ? tr('Risulta già concordato: quando è fatto, segnalo come pagato.') : tr('Arriva ai tuoi genitori come proposta: possono dire va bene o no.')}</p>
        <ErrorNote text={err} />
        <button className="btn primary">{isParent ? tr('Offri') : tr('Proponi')}</button>
      </form>
    </Sheet>
  )
}

/* ---------- Risparmio ---------- */
function SavingsCard({ memberId }: { memberId: string }) {
  const { family, me } = useFamily()
  const goals = useLive<SavingsGoal>('savings_goals', family.id, [{ column: 'created_at' }])
  const [adding, setAdding] = useState(false)
  const mine = goals.rows.filter((g) => g.member_id === memberId)
  const own = memberId === me.id
  async function add(g: SavingsGoal) {
    const v = window.prompt(tr('Quanto aggiungi a "{0}"? (€)', g.title), '5')
    if (v == null) return
    const c = toCents(v)
    if (c == null || Number.isNaN(c)) return
    await supabase.from('savings_goals').update({ saved_cents: g.saved_cents + c }).eq('id', g.id)
  }
  return (
    <Card title={tr('Risparmi')} icon={<PiggyBank size={20} />}
      action={own ? <button className="btn small add-btn" onClick={() => setAdding(true)} aria-label={tr('Nuovo obiettivo')}><Plus size={16} /> {tr('Aggiungi')}</button> : undefined}>
      {mine.length === 0 ? <Empty>{own ? tr('Metti un obiettivo, per esempio "Cuffie: 60 €", e segna quanto hai messo da parte.') : tr('Nessun obiettivo di risparmio.')}</Empty>
        : mine.map((g) => {
          const pct = Math.min(100, Math.round((g.saved_cents / g.target_cents) * 100))
          return (
            <div key={g.id} className="goal">
              <div className="goal-head"><b>{g.title}</b><span>{euro(g.saved_cents)} {tr('di')}{' '}{euro(g.target_cents)}</span></div>
              <div className="bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${g.title}: ${pct}%`}><i style={{ width: `${pct}%` }} /></div>
              {g.done_at ? <p className="info small">{tr('Obiettivo raggiunto!')}</p>
                : own && <button className="btn small ghost" onClick={() => add(g)}><Plus size={14} /> {tr('Aggiungi soldi')}</button>}
            </div>
          )
        })}
      {adding && <GoalSheet onClose={() => setAdding(false)} />}
    </Card>
  )
}

function GoalSheet({ onClose }: { onClose: () => void }) {
  const { me } = useFamily()
  const [title, setTitle] = useState('')
  const [target, setTarget] = useState('')
  const [saved, setSaved] = useState('')
  const [err, setErr] = useState<string | null>(null)
  async function save(e: React.FormEvent) {
    e.preventDefault()
    const t = toCents(target), s = toCents(saved) ?? 0
    if (!t || Number.isNaN(t) || Number.isNaN(s)) { setErr(tr('Controlla le cifre.')); return }
    const { error } = await supabase.from('savings_goals').insert({ member_id: me.id, title: title.trim(), target_cents: t, saved_cents: s })
    if (error) setErr(errorText(error)); else onClose()
  }
  return (
    <Sheet title={tr('Nuovo obiettivo di risparmio')} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <label>{tr('Per cosa')}<input required maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tr('Es. Cuffie')} /></label>
        <label>{tr('Quanto serve (€)')}<input inputMode="decimal" required value={target} onChange={(e) => setTarget(e.target.value)} placeholder={exampleAmount(60)} /></label>
        <label>{tr('Quanto hai già (€)')}<input inputMode="decimal" value={saved} onChange={(e) => setSaved(e.target.value)} placeholder="0" /></label>
        <ErrorNote text={err} />
        <button className="btn primary">{tr('Salva')}</button>
      </form>
    </Sheet>
  )
}

/* ---------- Rimborsi ---------- */
function ReimbCard({ rows }: { rows: Reimbursement[] }) {
  const { me, isParent, memberById } = useFamily()
  const [adding, setAdding] = useState(false)
  const open = rows.filter((r) => r.status === 'aperto')
  async function close(r: Reimbursement, status: 'saldato' | 'annullato') {
    await supabase.from('reimbursements').update({ status }).eq('id', r.id)
  }
  return (
    <Card title={tr('Rimborsi tra noi')} icon={<ArrowLeftRight size={20} />}
      action={<button className="btn small add-btn" onClick={() => setAdding(true)} aria-label={tr('Nuovo rimborso')}><Plus size={16} /> {tr('Aggiungi')}</button>}>
      <p className="muted small">{tr('Chi ha anticipato soldi per qualcun altro? Scrivilo qui così nessuno se lo dimentica.')}</p>
      {open.length === 0 ? <Empty>{tr('Nessun conto in sospeso.')}</Empty> : open.map((r) => {
        const debtor = memberById(r.debtor_id), creditor = memberById(r.creditor_id)
        const iOwe = r.debtor_id === me.id, owedToMe = r.creditor_id === me.id
        return (
          <div className="row row-stack" key={r.id}>
            <span className="row-text">
              <span className="row-title">{iOwe ? tr('Devi {0} a {1}', euro(r.amount_cents), creditor?.display_name) : owedToMe ? tr('{0} ti deve {1}', debtor?.display_name, euro(r.amount_cents)) : tr('{0} deve {1} a {2}', debtor?.display_name, euro(r.amount_cents), creditor?.display_name)}</span>
              <span className="row-meta">{r.title} · {shortDate(r.created_at.slice(0, 10))}</span>
            </span>
            <span className="row-actions">
              {(owedToMe || isParent) && <button className="btn small primary" onClick={() => close(r, 'saldato')}>{owedToMe ? tr('Li ho ricevuti') : r.debtor_id === me.id ? tr('Ho pagato') : tr('Segna come pagato')}</button>}
              {(r.created_by === me.id || isParent) && <button className="btn small ghost" onClick={() => close(r, 'annullato')}>{tr('Non vale più')}</button>}
            </span>
          </div>
        )
      })}
      {adding && <ReimbSheet onClose={() => setAdding(false)} />}
    </Card>
  )
}

function ReimbSheet({ onClose }: { onClose: () => void }) {
  const { me, members, isParent } = useFamily()
  const others = members.filter((m) => m.id !== me.id)
  const [dir, setDir] = useState<'mi_deve' | 'devo'>('mi_deve')
  const [other, setOther] = useState(others[0]?.id ?? '')
  const [title, setTitle] = useState('')
  const [amount, setAmount] = useState('')
  const [err, setErr] = useState<string | null>(null)
  async function save(e: React.FormEvent) {
    e.preventDefault()
    const c = toCents(amount)
    if (!c || Number.isNaN(c)) { setErr(tr('Scrivi una cifra, per esempio 12,50.')); return }
    const row = dir === 'mi_deve' ? { debtor_id: other, creditor_id: me.id } : { debtor_id: me.id, creditor_id: other }
    const { error } = await supabase.from('reimbursements').insert({ ...row, title: title.trim(), amount_cents: c })
    if (error) setErr(errorText(error)); else onClose()
  }
  return (
    <Sheet title={tr('Nuovo rimborso')} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <Segmented label={tr('Direzione')} value={dir} onChange={setDir} options={[{ id: 'mi_deve', label: tr('Mi deve dei soldi') }, { id: 'devo', label: tr('Devo dei soldi') }]} />
        <label>{dir === 'mi_deve' ? tr('Chi ti deve i soldi') : tr('A chi li devi')}
          <select value={other} onChange={(e) => setOther(e.target.value)}>{others.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}</select>
        </label>
        <label>{tr('Per cosa')}<input required maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tr('Es. pizza di sabato')} /></label>
        <label>{tr('Quanto (€)')}<input inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={exampleAmount(12)} /></label>
        {!isParent && <p className="muted small">{tr('Lo vedete solo voi due e i genitori.')}</p>}
        <ErrorNote text={err} />
        <button className="btn primary">{tr('Salva')}</button>
      </form>
    </Sheet>
  )
}

/* ---------- Budget di famiglia (solo genitori) ---------- */
function BudgetCard() {
  const { family } = useFamily()
  const { requireUnlock } = useParentArea()
  const budgets = useLive<Budget>('budgets', family.id, [{ column: 'created_at' }])
  const exp = useLive<BudgetExpense>('budget_expenses', family.id, [{ column: 'spent_on', ascending: false }])
  const [editing, setEditing] = useState<Budget | 'new' | null>(null)
  const [spending, setSpending] = useState<Budget | null>(null)
  const month = today().slice(0, 7)
  const active = budgets.rows.filter((b) => b.active)

  async function openEdit(b: Budget | 'new') { if (await requireUnlock()) setEditing(b) }

  return (
    <Card title={tr('Budget di famiglia')} icon={<PieChart size={20} />}
      action={<button className="btn small ghost" onClick={() => openEdit('new')}><Lock size={14} /> {tr('Nuova voce')}</button>}>
      <p className="muted small">{tr('Lo vedono solo i genitori. Le voci si cambiano con il PIN, le spese si segnano liberamente.')}</p>
      {active.length === 0 ? <Empty>{tr('Nessuna voce. Esempi: Spesa 600 €, Svago 100 €, Scuola 50 € al mese.')}</Empty> : active.map((b) => {
        const spent = exp.rows.filter((e) => e.budget_id === b.id && e.spent_on.startsWith(month)).reduce((s, e) => s + e.amount_cents, 0)
        const pct = b.monthly_cents ? Math.round((spent / b.monthly_cents) * 100) : 0
        return (
          <div key={b.id} className="goal">
            <div className="goal-head"><button className="link" onClick={() => openEdit(b)}>{b.title}</button><span>{euro(spent)} {tr('di')}{' '}{euro(b.monthly_cents)} {tr('questo mese')}</span></div>
            <div className={`bar ${pct > 100 ? 'over' : ''}`} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${b.title}: ${pct}%`}><i style={{ width: `${Math.min(100, pct)}%` }} /></div>
            {pct > 100 && <p className="error small">{tr('Superato di')}{' '}{euro(spent - b.monthly_cents)}</p>}
            <button className="btn small ghost" onClick={() => setSpending(b)}><Plus size={14} /> {tr('Segna una spesa')}</button>
          </div>
        )
      })}
      {editing && <BudgetSheet b={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {spending && <ExpenseSheet b={spending} onClose={() => setSpending(null)} />}
    </Card>
  )
}

function BudgetSheet({ b, onClose }: { b: Budget | null; onClose: () => void }) {
  const [title, setTitle] = useState(b?.title ?? '')
  const [amount, setAmount] = useState(b ? String(b.monthly_cents / 100).replace('.', ',') : '')
  const [err, setErr] = useState<string | null>(null)
  async function save(e: React.FormEvent) {
    e.preventDefault()
    const c = toCents(amount)
    if (c == null || Number.isNaN(c)) { setErr(tr('Scrivi una cifra, per esempio 600.')); return }
    const row = { title: title.trim(), monthly_cents: c }
    const { error } = b ? await supabase.from('budgets').update(row).eq('id', b.id) : await supabase.from('budgets').insert(row)
    if (error) setErr(errorText(error)); else onClose()
  }
  async function remove() {
    if (b && window.confirm(tr('Eliminare la voce "{0}" con tutte le sue spese?', b.title))) { await supabase.from('budgets').delete().eq('id', b.id); onClose() }
  }
  return (
    <Sheet title={b ? tr('Modifica voce di budget') : tr('Nuova voce di budget')} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <label>{tr('Voce')}<input required maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tr('Es. Spesa')} /></label>
        <label>{tr('Al mese (€)')}<input inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={exampleAmount(600)} /></label>
        <ErrorNote text={err} />
        <button className="btn primary">{tr('Salva')}</button>
        {b && <button type="button" className="btn ghost small" onClick={remove}>{tr('Elimina la voce')}</button>}
      </form>
    </Sheet>
  )
}

function ExpenseSheet({ b, onClose }: { b: Budget; onClose: () => void }) {
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [day, setDay] = useState(today())
  const [err, setErr] = useState<string | null>(null)
  async function save(e: React.FormEvent) {
    e.preventDefault()
    const c = toCents(amount)
    if (!c || Number.isNaN(c)) { setErr(tr('Scrivi una cifra, per esempio 45,20.')); return }
    const { error } = await supabase.from('budget_expenses').insert({ budget_id: b.id, amount_cents: c, note: note.trim() || null, spent_on: day })
    if (error) setErr(errorText(error)); else onClose()
  }
  return (
    <Sheet title={`Spesa: ${b.title}`} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <label>{tr('Quanto (€)')}<input inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={exampleAmount(45)} /></label>
        <label>{tr('Quando')}<input type="date" value={day} onChange={(e) => setDay(e.target.value)} /></label>
        <label>{tr('Nota (facoltativa)')}<input maxLength={120} value={note} onChange={(e) => setNote(e.target.value)} placeholder={tr('Es. supermercato')} /></label>
        <ErrorNote text={err} />
        <button className="btn primary">{tr('Salva')}</button>
      </form>
    </Sheet>
  )
}
