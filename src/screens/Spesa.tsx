import { useState } from 'react'
import { ShoppingCart, Trash2 } from 'lucide-react'
import { errorText } from '../lib/supabase'
import { write } from '../lib/offline'
import { useFamily, useLive } from '../lib/family'
import { DEPARTMENTS } from '../lib/types'
import type { Department, ShoppingItem } from '../lib/types'
import { Card, Empty, ErrorNote } from '../components/ui'
import { tr } from '../lib/i18n'

// Suggerimento automatico del reparto da poche parole chiave (si può sempre cambiare).
const GUESS: [RegExp, Department][] = [
  [/mel|pera|banan|insalat|pomodor|zucchin|patat|cipoll|frutt|verdur|limon|aranc|caro|avocad|fragol|manzan|banan|lechug|tomat|papa|cebol|fruta|verdur|naranj|frutill|zapall/i, 'frutta_verdura'],
  [/pollo|manzo|carne|macinat|pesce|salmon|tonno fresco|prosciutt|salum|wurstel|pollo|carne|picad|pescad|jam[oó]n|salchich|milanes|chorizo|asado/i, 'carne_pesce'],
  [/latte|uova|yogurt|formagg|mozzarell|burro|panna|parmig|leche|huevo|queso|manteca|crema de leche|dulce de leche/i, 'latte_uova'],
  [/pane|pasta|riso|farin|biscott|cereal|olio|sale|zucchero|caff|tè|the |tonno|legum|passata|tortill|pan\b|fideo|arroz|harina|galletit|aceite|az[uú]car|caf[eé]|yerba|t[eé] |at[uú]n|lenteja|pur[eé]/i, 'pane_dispensa'],
  [/surgel|gelat|bastoncin|congelad|helado/i, 'surgelati'],
  [/acqua|succo|bibit|birra|vino|coca|agua|jugo|gaseosa|cerveza|soda/i, 'bevande'],
  [/detersiv|carta|sacchett|spugn|piatti|lavatric|candegg|lavandina|detergente|papel|bolsa|esponja|jab[oó]n en polvo/i, 'casa_pulizia'],
  [/shampoo|bagnoschiuma|dentifric|spazzolin|deodor|assorbent|crema|cotone|champ[uú]|jab[oó]n|pasta dental|cepillo|desodorante|toallita|algod[oó]n/i, 'igiene'],
]
const guess = (s: string): Department => GUESS.find(([re]) => re.test(s))?.[1] ?? 'altro'

export function Spesa({ embedded = false }: { embedded?: boolean }) {
  const { family, memberById, me } = useFamily()
  const list = useLive<ShoppingItem>('shopping_items', family.id, [{ column: 'created_at' }])
  const [name, setName] = useState('')
  const [dept, setDept] = useState<Department | ''>('')
  const [err, setErr] = useState<string | null>(null)

  async function add(e: React.FormEvent) {
    e.preventDefault()
    const n = name.trim()
    if (!n) return
    setErr(null)
    const department = dept || guess(n)
    const { error, queued } = await write({ kind: 'insert', table: 'shopping_items', values: { name: n, department } })
    if (error) { setErr(errorText({ message: error })); return }
    if (queued) list.setRows((rows) => [...rows, { id: `tmp-${Date.now()}`, name: n, department, checked: false, created_by: me.id }])
    setName(''); setDept('')
  }
  async function toggle(i: ShoppingItem) {
    list.setRows((rows) => rows.map((r) => (r.id === i.id ? { ...r, checked: !r.checked } : r)))
    if (i.id.startsWith('tmp-')) return
    await write({ kind: 'update', table: 'shopping_items', values: { checked: !i.checked }, match: { id: i.id } })
  }
  async function clearChecked() {
    const ids = list.rows.filter((r) => r.checked).map((r) => r.id)
    if (ids.length && window.confirm(tr('Togliere {0} cose già prese?', ids.length))) {
      list.setRows((rows) => rows.filter((r) => !r.checked))
      for (const id of ids) if (!id.startsWith('tmp-')) await write({ kind: 'delete', table: 'shopping_items', match: { id } })
    }
  }
  async function remove(i: ShoppingItem) {
    list.setRows((rows) => rows.filter((r) => r.id !== i.id))
    if (!i.id.startsWith('tmp-')) await write({ kind: 'delete', table: 'shopping_items', match: { id: i.id } })
  }

  const toBuy = list.rows.filter((r) => !r.checked).length
  const checked = list.rows.length - toBuy

  return (
    <div className={embedded ? 'stack' : 'screen'}>
      <Card title={embedded ? tr('Cosa manca?') : tr('Lista della spesa')} icon={<ShoppingCart size={20} />}
        action={<span className="pill pill-calm">{toBuy} {tr('da prendere')}</span>}>
        <form className="add-inline" onSubmit={add}>
          <input aria-label={tr('Cosa serve')} maxLength={80} placeholder={tr('Latte, pane, shampoo…')} value={name} onChange={(e) => setName(e.target.value)} />
          <select aria-label={tr('Reparto')} value={dept} onChange={(e) => setDept(e.target.value as Department | '')}>
            <option value="">{tr('Reparto automatico')}</option>
            {DEPARTMENTS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
          </select>
          <button className="btn primary">{tr('Aggiungi')}</button>
        </form>
        <ErrorNote text={err} />
      </Card>

      {list.loading ? <Empty>{tr('Carico…')}</Empty> : list.rows.length === 0 ? (
        <div className="empty-art">
          <img src="/illustrazioni/spesa.webp" alt="" width={720} height={354} />
          <p>{tr('La lista è vuota. Chiunque in famiglia può aggiungere: chi va a fare la spesa spunta.')}</p>
        </div>
      ) : (
        <div className="grid">
          {DEPARTMENTS.map((d) => {
            const items = list.rows.filter((r) => r.department === d.id)
            if (!items.length) return null
            return (
              <Card key={d.id} title={d.label}>
                {items.map((i) => (
                  <div key={i.id} className={`row ${i.checked ? 'is-done' : ''}`}>
                    <label className="row-main">
                      <input type="checkbox" checked={i.checked} onChange={() => toggle(i)} />
                      <span className="row-text"><span className="row-title">{i.name}</span>
                        <span className="row-meta">{tr('aggiunto da')}{' '}{memberById(i.created_by)?.display_name ?? '—'}</span></span>
                    </label>
                    <button className="icon-btn subtle" onClick={() => remove(i)} aria-label={`Togli ${i.name}`}><Trash2 size={18} /></button>
                  </div>
                ))}
              </Card>
            )
          })}
        </div>
      )}
      {checked > 0 && <button className="btn ghost center" onClick={clearChecked}>{tr('Togli le')}{' '}{checked} {tr('cose già prese')}</button>}
    </div>
  )
}
