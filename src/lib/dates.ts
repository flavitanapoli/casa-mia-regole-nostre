import { tr, lang, locale, setMoneySymbol } from './i18n'
const DAYS = lang === 'es'
  ? ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
  : ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato']
const MONTHS = lang === 'es'
  ? ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
  : ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre']

/** Data locale in formato YYYY-MM-DD (senza conversioni UTC che spostano il giorno). */
export function iso(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

export function parseDay(s: string): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function addDays(d: Date, n: number): Date {
  const r = new Date(d)
  r.setDate(r.getDate() + n)
  return r
}

export function startOfWeek(d: Date): Date {
  const r = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const shift = (r.getDay() + 6) % 7 // lunedì = 0
  return addDays(r, -shift)
}

export const today = () => iso(new Date())

export function daysFromToday(day: string): number {
  const t = parseDay(today()).getTime()
  return Math.round((parseDay(day).getTime() - t) / 86_400_000)
}

export function weekdayName(d: Date) { return DAYS[d.getDay()] }
export function monthName(m: number) { return MONTHS[m] }

export function longDate(day: string): string {
  const d = parseDay(day)
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`
}

export function shortDate(day: string): string {
  const d = parseDay(day)
  return `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`
}

export function hhmm(t: string | null): string { return t ? t.slice(0, 5) : '' }

/** Etichetta del countdown, sempre a parole (mai solo colore). */
export function countdown(day: string): { text: string; tone: 'late' | 'urgent' | 'soon' | 'calm' } {
  const n = daysFromToday(day)
  if (n < 0) return { text: n === -1 ? tr('scaduto ieri') : tr('scaduto da {0} giorni', -n), tone: 'late' }
  if (n === 0) return { text: tr('oggi'), tone: 'urgent' }
  if (n === 1) return { text: tr('domani'), tone: 'urgent' }
  if (n <= 3) return { text: tr('tra {0} giorni', n), tone: 'soon' }
  return { text: tr('tra {0} giorni', n), tone: 'calm' }
}

export function hoursLeft(ts: string): number {
  return Math.round((new Date(ts).getTime() - Date.now()) / 3_600_000)
}

export const DAY_COLORS = ['#fef3c7', '#dbeafe', '#dcfce7', '#ffe4e6', '#ede9fe', '#ffedd5', '#fce7f3'] // lun..dom

export function dayColor(d: Date) { return DAY_COLORS[(d.getDay() + 6) % 7] }

/** Moneta della famiglia (EUR in Italia, ARS in Argentina). La imposta il caricamento della famiglia. */
export type Currency = 'EUR' | 'ARS'
let currency: Currency = 'EUR'
export function setCurrency(c: string | null | undefined) { currency = c === 'ARS' ? 'ARS' : 'EUR'; setMoneySymbol(currency === 'ARS' ? '$' : '€') }
export function getCurrency(): Currency { return currency }
export const currencySymbol = () => (currency === 'ARS' ? '$' : '€')
/** Gli importi d'esempio sono pensati in euro. In pesos: circa 1.800 pesos per euro (Flavita, 19/12/2026),
 *  arrotondati a due cifre significative perché sembrino cifre vere (48 € → 86.000). Solo per i suggerimenti. */
export const ARS_PER_EUR = 1800
export const exampleAmount = (eur: number) => {
  if (currency !== 'ARS') return String(eur)
  const v = eur * ARS_PER_EUR
  const step = 10 ** Math.max(0, Math.floor(Math.log10(v)) - 1)
  return new Intl.NumberFormat('es-AR').format(Math.round(v / step) * step)
}

/** Importo nella moneta della famiglia (il nome resta "euro" per non toccare tutto il codice). */
export function euro(cents: number | null): string {
  if (cents == null) return ''
  const whole = cents % 100 === 0
  return new Intl.NumberFormat(locale, {
    style: 'currency', currency,
    minimumFractionDigits: currency === 'ARS' && whole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(cents / 100)
}
