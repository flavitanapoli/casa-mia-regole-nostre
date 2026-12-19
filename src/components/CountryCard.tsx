import { useState } from 'react'
import { Globe } from 'lucide-react'
import { supabase, errorText } from '../lib/supabase'
import { useFamily } from '../lib/family'
import { tr } from '../lib/i18n'
import { COUNTRIES } from '../lib/countries'
import { Card, ErrorNote, Segmented } from './ui'

/** Paese della famiglia (solo genitori): cambia moneta e ora dei promemoria. */
export function CountryCard({ onSaved }: { onSaved: () => void }) {
  const { family } = useFamily()
  const [country, setCountry] = useState<'IT' | 'AR'>(family.country ?? 'IT')
  const [err, setErr] = useState<string | null>(null)
  async function choose(next: 'IT' | 'AR') {
    if (next === country) return
    const before = country
    setCountry(next); setErr(null)
    const { error } = await supabase.rpc('set_family_country', { p_country: next })
    if (error) { setErr(errorText(error)); setCountry(before) } else onSaved()
  }
  return (
    <Card title={tr('Dove vivete')} icon={<Globe size={20} />}>
      <Segmented label={tr('Dove vivete')} value={country} onChange={(v) => void choose(v)} options={COUNTRIES.map((c) => ({ id: c.id, label: c.label }))} />
      <p className="muted small">{tr('Decide la moneta (euro o pesos) e l\'ora dei promemoria: alle 7:30 e alle 19:00 dell\'ora di casa vostra. Gli importi già scritti non vengono convertiti.')}</p>
      <ErrorNote text={err} />
    </Card>
  )
}
