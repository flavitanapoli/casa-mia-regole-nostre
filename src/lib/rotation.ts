import { addDays, iso, parseDay, startOfWeek } from './dates'
import type { Member, Responsibility } from './types'

const DAY = 86_400_000
const diffDays = (a: string, b: string) => Math.round((parseDay(a).getTime() - parseDay(b).getTime()) / DAY)

/** Inizio del periodo che contiene il giorno: il giorno stesso o il lunedì della settimana. */
export function periodStart(r: Pick<Responsibility, 'frequency'>, day: string): string {
  return r.frequency === 'giornaliera' ? day : iso(startOfWeek(parseDay(day)))
}

/** Di chi è il turno. Stessa regola del database (private.assignee). */
export function assignee(r: Responsibility, day: string): string | null {
  const n = r.rotation.length
  if (!n) return null
  const steps = r.frequency === 'giornaliera'
    ? diffDays(day, r.rotation_start)
    : diffDays(periodStart(r, day), periodStart(r, r.rotation_start)) / 7
  return r.rotation[((steps % n) + n) % n]
}

/** Numero della settimana dal 5 gennaio 2026 (un lunedì): serve per i turni dei ragazzi. */
export function weekIndex(day: string): number {
  return Math.floor(diffDays(iso(startOfWeek(parseDay(day))), '2026-01-05') / 7)
}

/** A quale ragazzo tocca questa settimana (menu, serata a tema). Offset diverso per non far coincidere i turni. */
export function teenOfWeek(members: Member[], day: string, offset = 0): Member | undefined {
  const teens = members.filter((m) => m.role === 'teen')
  if (!teens.length) return undefined
  const i = weekIndex(day) + offset
  return teens[((i % teens.length) + teens.length) % teens.length]
}

export const nextSunday = (from: string): string => {
  const d = parseDay(from)
  return iso(addDays(d, (7 - d.getDay()) % 7))
}
