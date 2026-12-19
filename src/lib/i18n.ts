import { es } from './i18n-es'

/**
 * Lingue di Accordia. Il testo italiano è la chiave: tr('Ciao {0}', nome).
 * Se manca una traduzione si vede l'italiano (mai una chiave tecnica).
 * La lingua si sceglie all'avvio (localStorage → lingua del telefono); cambiarla ricarica l'app,
 * così anche i testi calcolati una volta sola (esempi, etichette) sono nella lingua giusta.
 */
export type Lang = 'it' | 'es'
export const LANGS: { id: Lang; label: string; flag: string }[] = [
  { id: 'it', label: 'Italiano', flag: '🇮🇹' },
  { id: 'es', label: 'Español', flag: '🇦🇷' },
]
const KEY = 'accordia-lang'

function initial(): Lang {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved === 'it' || saved === 'es') return saved
  } catch { /* niente localStorage */ }
  const nav = typeof navigator !== 'undefined' ? navigator.language || '' : ''
  return nav.toLowerCase().startsWith('es') ? 'es' : 'it'
}

export const lang: Lang = initial()
if (typeof document !== 'undefined') document.documentElement.lang = lang

/** Simbolo della moneta della famiglia: i testi scritti con € lo mostrano giusto anche in pesos. */
let moneySymbol = '€'
export function setMoneySymbol(sym: string) { moneySymbol = sym }

const DICTS: Record<Lang, Record<string, string> | null> = { it: null, es }

export function tr(text: string, ...args: unknown[]): string {
  const dict = DICTS[lang]
  let out = (dict && dict[text]) || text
  if (args.length) out = out.replace(/\{(\d+)\}/g, (m, i) => (Number(i) < args.length ? String(args[Number(i)] ?? '') : m))
  return moneySymbol === '€' ? out : out.replace(/€/g, moneySymbol)
}

/** Cambia lingua e ricarica. Se la lingua è già quella, non fa niente. */
export function setLang(next: Lang) {
  if (next === lang) return
  try { localStorage.setItem(KEY, next) } catch { /* ignora */ }
  window.location.reload()
}

/** Locale per date e numeri. */
export const locale = lang === 'es' ? 'es-AR' : 'it-IT'
