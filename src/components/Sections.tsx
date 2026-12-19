import { useState } from 'react'
import { LayoutGrid, GraduationCap, ShoppingCart, Repeat, Timer, Utensils, PartyPopper, Wallet, ScrollText, MessageCircle, Hammer } from 'lucide-react'
import type { ReactNode } from 'react'
import { supabase, errorText } from '../lib/supabase'
import { useFamily } from '../lib/family'
import { SECTIONS, DEFAULT_SECTIONS, type SectionId } from '../lib/sections'
import { Card, ErrorNote } from './ui'
import { tr } from '../lib/i18n'

export const SECTION_ICON: Record<SectionId, ReactNode> = {
  scuola: <GraduationCap size={22} />, spesa: <ShoppingCart size={22} />, turni: <Repeat size={22} />,
  riordino: <Timer size={22} />, menu: <Utensils size={22} />, serata: <PartyPopper size={22} />,
  soldi: <Wallet size={22} />, lavoretti: <Hammer size={22} />, regole: <ScrollText size={22} />, parliamone: <MessageCircle size={22} />,
}

/** Il genitore sceglie quali parti dell'app usa la famiglia. Spente, spariscono per tutti; i dati restano. */
export function SectionsCard({ onSaved }: { onSaved: () => void }) {
  const { family, isParent } = useFamily()
  const [on, setOn] = useState<SectionId[]>((family.sections ?? DEFAULT_SECTIONS) as SectionId[])
  const [err, setErr] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  async function toggle(id: SectionId) {
    const next = on.includes(id) ? on.filter((x) => x !== id) : [...on, id]
    setOn(next); setErr(null); setSaved(false)
    const { error } = await supabase.rpc('set_family_sections', { p_sections: next })
    if (error) { setErr(errorText(error)); setOn(on) } else { setSaved(true); onSaved() }
  }

  return (
    <Card title={tr('Cosa usa la vostra famiglia')} icon={<LayoutGrid size={20} />}>
      <p className="muted">{tr('Accendete solo quello che vi serve: il resto sparisce dall\'app per tutti. Potete cambiare idea quando volete, niente va perso.')}</p>
      <div className="switches">
        {SECTIONS.filter((s) => !s.under || on.includes(s.under)).map((s) => (
          <label key={s.id} className={`switch-row ${on.includes(s.id) ? 'is-on' : ''} ${s.under ? 'sub' : ''}`}>
            <span className="switch-icon" aria-hidden>{SECTION_ICON[s.id]}</span>
            <span className="row-text">
              <span className="row-title">{s.title}</span>
              <span className="row-meta">{s.text}</span>
            </span>
            <input type="checkbox" role="switch" className="switch" checked={on.includes(s.id)} disabled={!isParent} onChange={() => toggle(s.id)} />
          </label>
        ))}
      </div>
      {!isParent && <p className="muted small">{tr('Le sezioni le scelgono i genitori.')}</p>}
      {saved && <p className="muted small">{tr('Salvato.')}</p>}
      <ErrorNote text={err} />
    </Card>
  )
}
