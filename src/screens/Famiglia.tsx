import { useEffect, useState } from 'react'
import { Users, UserPlus, Lock, ScrollText, Settings, Copy, Ban, UserMinus } from 'lucide-react'
import { supabase, errorText } from '../lib/supabase'
import { useFamily } from '../lib/family'
import type { AuditEntry, Invite, Member } from '../lib/types'
import { MEMBER_COLORS } from '../lib/types'
import { Card, Empty, ErrorNote, Segmented } from '../components/ui'
import { useParentArea } from '../components/ParentArea'
import { DataCard, SecurityCard } from '../components/Security'
import { PromemoriaCard } from '../components/Promemoria'
import { SectionsCard } from '../components/Sections'

const ACTION_LABEL: Record<string, string> = {
  famiglia_creata: 'ha creato la famiglia',
  invito_creato: 'ha creato un invito',
  invito_revocato: 'ha revocato un invito',
  invito_accettato: 'è entrato in famiglia',
  membro_rimosso: 'ha rimosso un membro',
  pin_impostato: 'ha impostato il PIN',
  pin_cambiato: 'ha cambiato il PIN',
  pin_bloccato: 'PIN bloccato dopo troppi tentativi',
  accordo_creato: 'ha scritto una regola',
  accordo_modificato: 'ha modificato una regola',
  accordo_eliminato: 'ha eliminato una regola',
  sezioni_cambiate: 'ha cambiato le sezioni dell\u2019app',
  pin_reimpostato: 'ha reimpostato il PIN dimenticato',
  '2fa_attivata': 'ha attivato la verifica in due passaggi',
  '2fa_disattivata': 'ha disattivato la verifica in due passaggi',
  dati_famiglia_esportati: 'ha scaricato i dati della famiglia',
  account_eliminato: 'ha eliminato il suo account',
  paghetta_impostata: 'ha impostato una paghetta',
  paghetta_tolta: 'ha tolto una paghetta',
  budget_creato: 'ha creato una voce di budget',
  budget_modificato: 'ha modificato il budget',
  budget_eliminato: 'ha eliminato una voce di budget',
}

export function Famiglia({ prefs, setPrefs }: { prefs: Prefs; setPrefs: (p: Prefs) => void }) {
  const { family, members, me, isParent, reload } = useFamily()
  const { requireUnlock, lock } = useParentArea()
  const [unlocked, setUnlocked] = useState(false)

  async function openParentArea() {
    if (await requireUnlock()) setUnlocked(true)
  }
  async function closeParentArea() {
    await lock()
    setUnlocked(false)
  }

  return (
    <div className="screen">
      <header className="screen-head"><h1><Users size={26} /> {family.name}</h1></header>

      <Card title="Chi c'è" icon={<Users size={20} />}>
        {members.map((m) => (
          <MemberRow key={m.id} m={m} isMe={m.id === me.id} canRemove={isParent && unlocked && m.id !== me.id} onChanged={reload} />
        ))}
      </Card>

      {isParent && <SectionsCard onSaved={reload} />}

      <ProfileCard onSaved={reload} />

      {isParent && (unlocked ? (
        <>
          <Invites />
          <AuditLog />
          <button className="btn ghost center" onClick={closeParentArea}><Lock size={16} /> Chiudi area genitori</button>
        </>
      ) : (
        <Card title="Area genitori" icon={<Lock size={20} />}>
          <p className="muted">Inviti, rimozione membri e registro di chi ha fatto cosa. Protetta dal tuo PIN, che il database controlla davvero: non basta avere il telefono in mano.</p>
          <button className="btn primary" onClick={openParentArea}>Apri con il PIN</button>
        </Card>
      ))}

      <Card title="Come vedi l'app" icon={<Settings size={20} />}>
        <label className="check"><input type="checkbox" checked={prefs.bigText} onChange={(e) => setPrefs({ ...prefs, bigText: e.target.checked })} /> Caratteri grandi</label>
        <label className="check"><input type="checkbox" checked={prefs.highContrast} onChange={(e) => setPrefs({ ...prefs, highContrast: e.target.checked })} /> Contrasto alto</label>
      </Card>
      <PromemoriaCard />
      <SecurityCard />
      <DataCard />
    </div>
  )
}

export interface Prefs { bigText: boolean; highContrast: boolean }

function MemberRow({ m, isMe, canRemove, onChanged }: { m: Member; isMe: boolean; canRemove: boolean; onChanged: () => void }) {
  const [err, setErr] = useState<string | null>(null)
  async function remove() {
    if (!window.confirm(`Rimuovere ${m.display_name} dalla famiglia? Le sue cose personali verranno cancellate.`)) return
    const { error } = await supabase.rpc('remove_member', { p_member_id: m.id })
    if (error) setErr(errorText(error)); else onChanged()
  }
  return (
    <div className="row">
      <span className="row-main">
        <i className="avatar" style={{ background: m.color }} aria-hidden>{m.display_name.slice(0, 1).toUpperCase()}</i>
        <span className="row-text">
          <span className="row-title">{m.display_name}{isMe && ' (tu)'}</span>
          <span className="row-meta">{m.role === 'parent' ? 'Genitore' : 'Ragazzo/a'}{m.birth_year ? ` · ${new Date().getFullYear() - m.birth_year} anni circa` : ''}</span>
        </span>
      </span>
      {canRemove && <button className="icon-btn subtle" onClick={remove} aria-label={`Rimuovi ${m.display_name}`}><UserMinus size={18} /></button>}
      <ErrorNote text={err} />
    </div>
  )
}

function ProfileCard({ onSaved }: { onSaved: () => void }) {
  const { me } = useFamily()
  const [name, setName] = useState(me.display_name)
  const [color, setColor] = useState(me.color)
  const [msg, setMsg] = useState<string | null>(null)
  async function save(e: React.FormEvent) {
    e.preventDefault()
    const { error } = await supabase.rpc('update_member', { p_member_id: me.id, p_display_name: name, p_color: color })
    setMsg(error ? errorText(error) : 'Salvato.')
    if (!error) onSaved()
  }
  return (
    <Card title="Il tuo profilo">
      <form className="form" onSubmit={save}>
        <label>Nome<input maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <div className="colors" role="radiogroup" aria-label="Il tuo colore">
          {MEMBER_COLORS.map((c) => (
            <button type="button" key={c} role="radio" aria-checked={color === c} aria-label={`Colore ${c}`}
              className={color === c ? 'swatch on' : 'swatch'} style={{ background: c }} onClick={() => setColor(c)} />
          ))}
        </div>
        <button className="btn">Salva</button>
        {msg && <p className="info" role="status">{msg}</p>}
      </form>
    </Card>
  )
}

function Invites() {
  const [list, setList] = useState<Invite[]>([])
  const [role, setRole] = useState<'teen' | 'parent'>('teen')
  const [name, setName] = useState('')
  const [hours, setHours] = useState('72')
  const [created, setCreated] = useState<{ code: string; expires_at: string; name: string } | null>(null)
  const [err, setErr] = useState<string | null>(null)

  async function load() {
    const { data } = await supabase.from('invites')
      .select('id,role,display_name,created_at,expires_at,used_at,revoked_at').order('created_at', { ascending: false }).limit(20)
    setList((data ?? []) as Invite[])
  }
  useEffect(() => { void load() }, [])

  async function create(e: React.FormEvent) {
    e.preventDefault()
    setErr(null)
    const { data, error } = await supabase.rpc('create_invite', { p_role: role, p_display_name: name, p_hours: Number(hours) })
    if (error) return setErr(errorText(error))
    const d = data as { code: string; expires_at: string }
    setCreated({ ...d, name })
    setName('')
    void load()
  }
  async function revoke(id: string) {
    const { error } = await supabase.rpc('revoke_invite', { p_invite_id: id })
    if (error) setErr(errorText(error)); else void load()
  }

  const link = created ? `${window.location.origin}/?invito=${created.code}` : ''
  const status = (i: Invite) => i.used_at ? 'usato' : i.revoked_at ? 'revocato' : new Date(i.expires_at) < new Date() ? 'scaduto' : 'attivo'

  return (
    <Card title="Invita in famiglia" icon={<UserPlus size={20} />}>
      <form className="form" onSubmit={create}>
        <Segmented label="Ruolo" value={role} onChange={setRole}
          options={[{ id: 'teen', label: 'Figlio/a (14+)' }, { id: 'parent', label: 'Genitore' }]} />
        <label>Nome<input required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="Es. Sofia" /></label>
        <label>Valido per
          <select value={hours} onChange={(e) => setHours(e.target.value)}>
            <option value="24">24 ore</option><option value="72">3 giorni</option><option value="168">7 giorni</option>
          </select>
        </label>
        <button className="btn primary">Crea invito</button>
        <ErrorNote text={err} />
      </form>
      {created && (
        <div className="invite-box" role="status">
          <p>Invito per <b>{created.name}</b>. Il codice si vede solo adesso: mandalo in privato.</p>
          <p className="code">{created.code}</p>
          <div className="actions">
            <button className="btn small" onClick={() => navigator.clipboard?.writeText(link)}><Copy size={16} /> Copia link</button>
            {'share' in navigator && <button className="btn small" onClick={() => navigator.share({ title: 'Invito in famiglia', text: 'Entra nella nostra famiglia sull\u2019app', url: link })}>Condividi</button>}
          </div>
          <p className="muted small">Monouso, scade il {new Date(created.expires_at).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })}.</p>
        </div>
      )}
      {list.length > 0 && <h3>Inviti recenti</h3>}
      {list.map((i) => (
        <div key={i.id} className="row">
          <span className="row-text"><span className="row-title">{i.display_name}</span>
            <span className="row-meta">{i.role === 'parent' ? 'Genitore' : 'Figlio/a'} · {status(i)}</span></span>
          {status(i) === 'attivo' && <button className="btn small ghost" onClick={() => revoke(i.id)}><Ban size={16} /> Revoca</button>}
        </div>
      ))}
    </Card>
  )
}

function AuditLog() {
  const { memberById } = useFamily()
  const [rows, setRows] = useState<AuditEntry[]>([])
  useEffect(() => {
    void supabase.from('audit_log').select('*').order('created_at', { ascending: false }).limit(50)
      .then(({ data }) => setRows((data ?? []) as AuditEntry[]))
  }, [])
  return (
    <Card title="Registro attività" icon={<ScrollText size={20} />}>
      {rows.length === 0 ? <Empty>Ancora niente.</Empty> : rows.map((r) => {
        const d = r.details as Record<string, string>
        const extra = d.per ?? d.nome ?? d.titolo ?? ''
        return (
          <div key={r.id} className="row">
            <span className="row-text">
              <span className="row-title">{memberById(r.actor_member_id)?.display_name ?? 'Qualcuno'} {ACTION_LABEL[r.action] ?? r.action}{extra ? `: ${extra}` : ''}</span>
              <span className="row-meta">{new Date(r.created_at).toLocaleString('it-IT', { dateStyle: 'medium', timeStyle: 'short' })}</span>
            </span>
          </div>
        )
      })}
    </Card>
  )
}
