import { Segmented } from '../components/ui'
import { lang } from '../lib/i18n'
import { COUNTRIES } from '../lib/countries'
import { SECTION_ICON } from '../components/Sections'
import { useState } from 'react'
import { ArrowLeft, Check, Copy, Share2, MessageCircle } from 'lucide-react'
import { supabase, errorText } from '../lib/supabase'
import { MEMBER_COLORS } from '../lib/types'
import { ErrorNote } from '../components/ui'
import { SECTIONS, defaultSectionsFor, type SectionId } from '../lib/sections'
import { APP_PROMISE } from '../config'
import { tr } from '../lib/i18n'

const TEMPLATES = [
  { title: tr('Telefono fuori dalla camera di notte'), what: tr('Dalle 22:30 i telefoni si ricaricano in cucina. Vale per tutti, genitori compresi.'), why: tr('Si dorme meglio e nessuno resta sveglio a scrollare.') },
  { title: tr('Rientro del sabato sera'), what: tr('Si decide l’orario prima di uscire. Se si fa tardi, si avvisa prima, non dopo.'), why: tr('Non è controllo: è sapere che stai bene.') },
  { title: tr('A tavola niente telefoni'), what: tr('Durante i pasti i telefoni stanno lontani dal tavolo, per tutti.'), why: tr('20 minuti al giorno per parlarci davvero.') },
  { title: tr('Camera in ordine entro domenica'), what: tr('Ognuno sistema la propria camera e il proprio bucato entro domenica sera.'), why: tr('Nessuno deve fare da maggiordomo agli altri.') },
]

type Invite = { name: string; role: 'teen' | 'parent'; code?: string }

export function CreateWizard({ onDone, onBack }: { onDone: () => void; onBack: () => void }) {
  const [step, setStep] = useState(1)
  const [family, setFamily] = useState('')
  const [country, setCountry] = useState<'IT' | 'AR'>(lang === 'es' ? 'AR' : 'IT')
  const [name, setName] = useState('')
  const [color, setColor] = useState(MEMBER_COLORS[0])
  const [pin, setPin] = useState('')
  const [pin2, setPin2] = useState('')
  const [invites, setInvites] = useState<Invite[]>([])
  const [inviteName, setInviteName] = useState('')
  const [inviteRole, setInviteRole] = useState<'teen' | 'parent'>('teen')
  const [chosen, setChosen] = useState<number[]>([])
  const [sections, setSections] = useState<SectionId[]>(() => defaultSectionsFor(lang === 'es' ? 'AR' : 'IT'))
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const total = sections.includes('regole') ? 6 : 5
  const next = () => { setErr(null); setStep((s) => s + 1) }
  const back = () => { setErr(null); if (step === 1) onBack(); else if (step <= 3) setStep((s) => s - 1) }

  async function createFamily() {
    setErr(null)
    if (!/^\d{4,6}$/.test(pin)) return setErr(tr('Il PIN ha da 4 a 6 cifre.'))
    if (pin !== pin2) return setErr(tr('I due PIN non coincidono.'))
    setBusy(true)
    const { error } = await supabase.rpc('create_family', { p_family_name: family, p_display_name: name, p_pin: pin, p_color: color })
    if (!error) {
      await supabase.rpc('unlock_parent_area', { p_pin: pin })
      if (country !== 'IT') await supabase.rpc('set_family_country', { p_country: country })
      if (lang !== 'it') await supabase.rpc('set_my_language', { p_lang: lang })
    }
    setBusy(false)
    if (error) setErr(errorText(error)); else next()
  }

  async function addInvite(e: React.FormEvent) {
    e.preventDefault()
    if (!inviteName.trim()) return
    setErr(null); setBusy(true)
    const { data, error } = await supabase.rpc('create_invite', { p_role: inviteRole, p_display_name: inviteName.trim(), p_hours: 168 })
    setBusy(false)
    if (error) return setErr(errorText(error))
    setInvites([...invites, { name: inviteName.trim(), role: inviteRole, code: (data as { code: string }).code }])
    setInviteName('')
  }

  async function saveSections() {
    setErr(null); setBusy(true)
    const { error } = await supabase.rpc('set_family_sections', { p_sections: sections })
    setBusy(false)
    if (error) return setErr(errorText(error))
    if (sections.includes('regole')) next(); else void finish()
  }

  async function finish() {
    setErr(null); setBusy(true)
    if (chosen.length && sections.includes('regole')) {
      const { error } = await supabase.from('agreements').insert(chosen.map((i) => TEMPLATES[i]))
      if (error) { setBusy(false); return setErr(errorText(error)) }
    }
    setBusy(false)
    localStorage.setItem('welcome', '1')
    onDone()
  }

  const link = (code: string) => `${window.location.origin}/?invito=${code}`
  const message = (i: Invite) =>
    tr('Ciao {0}! Ti ho aggiunto alla nostra famiglia su Accordia, l\'app per scadenze, spesa e regole di casa. Apri questo link e crea il tuo account: {1}\nIl codice vale 7 giorni e funziona una volta sola.', i.name, link(i.code!))

  return (
    <div className="auth wizard">
      <div className="wizard-top">
        {step <= 3 ? <button className="icon-btn" onClick={back} aria-label={tr('Indietro')}><ArrowLeft /></button> : <span />}
        <div className="steps" aria-label={tr('Passo {0} di {1}', step, total)}>
          {Array.from({ length: total }, (_, i) => <i key={i} className={i < step ? 'on' : ''} />)}
        </div>
        <span className="muted small">{step}/{total}</span>
      </div>

      <div className="card form">
        {step === 1 && (
          <form className="form" onSubmit={(e) => { e.preventDefault(); if (family.trim()) next() }}>
            <h2>{tr('Come si chiama la tua famiglia?')}</h2>
            <p className="muted">{tr('È il nome che vedrete tutti in cima all\'app.')}</p>
            <input autoFocus required maxLength={60} placeholder={tr('Es. Casa Rossi')} value={family} onChange={(e) => setFamily(e.target.value)} />
            <p className="field-title">{tr('Dove vivete?')}</p>
            <Segmented label={tr('Dove vivete?')} value={country} onChange={(c) => { setCountry(c); setSections(defaultSectionsFor(c)) }} options={COUNTRIES.map((c) => ({ id: c.id, label: c.label }))} />
            <p className="muted small">{tr('Serve per la moneta e per l\'ora dei promemoria.')}</p>
            <button className="btn primary">{tr('Avanti')}</button>
          </form>
        )}

        {step === 2 && (
          <form className="form" onSubmit={(e) => { e.preventDefault(); if (name.trim()) next() }}>
            <h2>{tr('E tu come ti chiami?')}</h2>
            <p className="muted">{tr('Come ti chiamano in casa: mamma, Giulia, Giuli…')}</p>
            <input autoFocus required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
            <span className="field">{tr('Scegli il tuo colore')}</span>
            <div className="colors" role="radiogroup" aria-label={tr('Il tuo colore')}>
              {MEMBER_COLORS.map((c) => (
                <button type="button" key={c} role="radio" aria-checked={color === c} aria-label={`Colore ${c}`}
                  className={color === c ? 'swatch on' : 'swatch'} style={{ background: c }} onClick={() => setColor(c)} />
              ))}
            </div>
            <button className="btn primary">{tr('Avanti')}</button>
          </form>
        )}

        {step === 3 && (
          <form className="form" onSubmit={(e) => { e.preventDefault(); void createFamily() }}>
            <h2>{tr('Scegli il PIN dei genitori')}</h2>
            <p className="muted">{tr('4 cifre, solo per voi genitori. Lo chiede l\'app quando inviti qualcuno o cambi una regola, così un figlio con il tuo telefono in mano non può farlo.')}</p>
            <input autoFocus inputMode="numeric" autoComplete="off" maxLength={6} className="pin-input" aria-label={tr('PIN')}
              value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
            <label>{tr('Ripetilo')}
              <input inputMode="numeric" autoComplete="off" maxLength={6} className="pin-input"
                value={pin2} onChange={(e) => setPin2(e.target.value.replace(/\D/g, ''))} />
            </label>
            <ErrorNote text={err} />
            <button className="btn primary" disabled={busy}>{busy ? tr('Creo la famiglia…') : tr('Crea la famiglia')}</button>
          </form>
        )}

        {step === 4 && (
          <div className="form">
            <h2>{tr('Chi altro c\'è in casa?')}</h2>
            <p className="muted">{tr('Scrivi il nome e ti preparo un invito da mandare su WhatsApp. Ognuno avrà il suo account e la sua password. I figli devono avere almeno 14 anni.')}</p>
            <form className="invite-add" onSubmit={addInvite}>
              <input placeholder={tr('Nome, es. Sofia')} maxLength={40} value={inviteName} onChange={(e) => setInviteName(e.target.value)} aria-label={tr('Nome')} />
              <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value as 'teen' | 'parent')} aria-label={tr('Ruolo')}>
                <option value="teen">{tr('Figlio/a')}</option>
                <option value="parent">{tr('Genitore')}</option>
              </select>
              <button className="btn" disabled={busy}>{tr('Aggiungi')}</button>
            </form>
            <ErrorNote text={err} />
            {invites.map((i) => (
              <div key={i.code} className="invite-box">
                <p><b>{i.name}</b> · {i.role === 'teen' ? tr('figlio/a') : tr('genitore')}</p>
                <div className="actions">
                  <a className="btn small primary" href={`https://wa.me/?text=${encodeURIComponent(message(i))}`} target="_blank" rel="noopener noreferrer">
                    <MessageCircle size={16} /> {tr('Manda su WhatsApp')}
                  </a>
                  {'share' in navigator && (
                    <button className="btn small" onClick={() => navigator.share({ text: message(i) })}><Share2 size={16} /> {tr('Altro')}</button>
                  )}
                  <button className="btn small ghost" onClick={() => navigator.clipboard?.writeText(message(i))}><Copy size={16} /> {tr('Copia')}</button>
                </div>
              </div>
            ))}
            <button className="btn primary" onClick={next}>{invites.length ? tr('Avanti') : tr('Lo faccio dopo')}</button>
          </div>
        )}

        {step === 5 && (
          <div className="form">
            <h2>{tr('Cosa vi serve?')}</h2>
            <p className="muted">{tr('Accendete solo quello che userete davvero: il resto non compare. Potrete cambiare idea quando volete, da Famiglia e impostazioni.')}</p>
            <div className="switches">
              {SECTIONS.filter((s) => !s.under || sections.includes(s.under)).map((s) => {
                const on = sections.includes(s.id)
                return (
                  <label key={s.id} className={`switch-row ${on ? 'is-on' : ''} ${s.under ? 'sub' : ''}`}>
                    <span className="switch-icon" aria-hidden>{SECTION_ICON[s.id]}</span>
                    <span className="row-text"><span className="row-title">{s.title}</span><span className="row-meta">{s.text}</span></span>
                    <input type="checkbox" role="switch" className="switch" checked={on}
                      onChange={() => setSections(on ? sections.filter((x) => x !== s.id) : [...sections, s.id])} />
                  </label>
                )
              })}
            </div>
            <p className="promise">{APP_PROMISE}</p>
            <ErrorNote text={err} />
            <button className="btn primary" disabled={busy} onClick={saveSections}>{busy ? tr('Salvo…') : tr('Avanti')}</button>
          </div>
        )}

        {step === 6 && (
          <div className="form">
            <h2>{tr('Le prime regole della casa')}</h2>
            <p className="muted">{tr('Sceglietene qualcuna da cui partire, se volete: dopo potrete cambiarle. Se ne parla a voce, qui si scrive solo quello che avete deciso.')}</p>
            <div className="templates">
              {TEMPLATES.map((t, i) => {
                const on = chosen.includes(i)
                return (
                  <button key={t.title} type="button" className={`template ${on ? 'on' : ''}`} aria-pressed={on}
                    onClick={() => setChosen(on ? chosen.filter((x) => x !== i) : [...chosen, i])}>
                    <span className="template-check" aria-hidden>{on && <Check size={16} />}</span>
                    <span><b>{t.title}</b><br /><span className="muted small">{t.what}</span></span>
                  </button>
                )
              })}
            </div>
            <ErrorNote text={err} />
            <button className="btn primary" disabled={busy} onClick={finish}>
              {busy ? tr('Salvo…') : chosen.length ? tr('Salva e inizia') : tr('Salto, inizio subito')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
