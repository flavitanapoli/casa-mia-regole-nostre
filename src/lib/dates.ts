const DAYS = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato']
const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre']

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
  if (n < 0) return { text: n === -1 ? 'scaduto ieri' : `scaduto da ${-n} giorni`, tone: 'late' }
  if (n === 0) return { text: 'oggi', tone: 'urgent' }
  if (n === 1) return { text: 'domani', tone: 'urgent' }
  if (n <= 3) return { text: `tra ${n} giorni`, tone: 'soon' }
  return { text: `tra ${n} giorni`, tone: 'calm' }
}

export function hoursLeft(ts: string): number {
  return Math.round((new Date(ts).getTime() - Date.now()) / 3_600_000)
}

export const DAY_COLORS = ['#fef3c7', '#dbeafe', '#dcfce7', '#ffe4e6', '#ede9fe', '#ffedd5', '#fce7f3'] // lun..dom

export function dayColor(d: Date) { return DAY_COLORS[(d.getDay() + 6) % 7] }

export function euro(cents: number | null): string {
  if (cents == null) return ''
  return new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(cents / 100)
}
