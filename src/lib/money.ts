/** Converte "12,50" o "12.5" in centesimi. Restituisce null se vuoto, NaN se non valido. */
export function toCents(s: string): number | null {
  const t = s.trim().replace(/[€$]/g, '').replace(/\s/g, '')
  if (!t) return null
  const n = Number(t.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'))
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN
}

export function mmss(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`
}
