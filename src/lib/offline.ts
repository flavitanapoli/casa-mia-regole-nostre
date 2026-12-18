import { useEffect, useState } from 'react'
import { supabase } from './supabase'

/**
 * Funzionamento offline.
 * - Lettura: ogni elenco viene salvato sul telefono (localStorage) e mostrato anche senza rete.
 * - Scrittura: le azioni semplici (spuntare, aggiungere alla spesa, segnare un turno fatto)
 *   senza rete finiscono in una coda e partono da sole appena torna la connessione.
 * Le regole di sicurezza restano quelle del database: la coda non scavalca niente.
 */

type Op =
  | { kind: 'insert'; table: string; values: Record<string, unknown> }
  | { kind: 'update'; table: string; values: Record<string, unknown>; match: Record<string, string> }
  | { kind: 'delete'; table: string; match: Record<string, string> }

const QKEY = 'accordia:queue'
const listeners = new Set<() => void>()

function readQueue(): Op[] {
  try { return JSON.parse(localStorage.getItem(QKEY) ?? '[]') as Op[] } catch { return [] }
}
function writeQueue(q: Op[]) {
  localStorage.setItem(QKEY, JSON.stringify(q))
  listeners.forEach((l) => l())
}

const isNetworkError = (e: unknown) =>
  !navigator.onLine || /Failed to fetch|NetworkError|Load failed|fetch failed/i.test(String((e as Error)?.message ?? e))

async function run(op: Op) {
  if (op.kind === 'insert') return supabase.from(op.table).insert(op.values)
  if (op.kind === 'update') return supabase.from(op.table).update(op.values).match(op.match)
  return supabase.from(op.table).delete().match(op.match)
}

/** Esegue subito se c'è rete, altrimenti mette in coda. Restituisce un messaggio d'errore o null. */
export async function write(op: Op): Promise<{ error: string | null; queued: boolean }> {
  if (!navigator.onLine) { writeQueue([...readQueue(), op]); return { error: null, queued: true } }
  try {
    const { error } = await run(op)
    if (error && isNetworkError(error)) { writeQueue([...readQueue(), op]); return { error: null, queued: true } }
    return { error: error?.message ?? null, queued: false }
  } catch (e) {
    if (isNetworkError(e)) { writeQueue([...readQueue(), op]); return { error: null, queued: true } }
    return { error: String((e as Error).message ?? e), queued: false }
  }
}

let flushing = false
/** Manda le modifiche in coda. Quelle rifiutate dal database vengono scartate e contate. */
export async function flush(): Promise<number> {
  if (flushing || !navigator.onLine) return 0
  flushing = true
  let rejected = 0
  try {
    let q = readQueue()
    while (q.length && navigator.onLine) {
      try {
        const { error } = await run(q[0])
        if (error && isNetworkError(error)) break
        if (error) rejected++
      } catch (e) {
        if (isNetworkError(e)) break
        rejected++
      }
      q = q.slice(1)
      writeQueue(q)
    }
  } finally { flushing = false }
  return rejected
}

export function usePendingCount() {
  const [n, setN] = useState(() => readQueue().length)
  useEffect(() => {
    const l = () => setN(readQueue().length)
    listeners.add(l)
    return () => { listeners.delete(l) }
  }, [])
  return n
}

/* ---------- Copia locale degli elenchi ---------- */
export function readCache<T>(key: string): T | null {
  try { const v = localStorage.getItem(`accordia:cache:${key}`); return v ? (JSON.parse(v) as T) : null } catch { return null }
}
export function writeCache(key: string, value: unknown) {
  try { localStorage.setItem(`accordia:cache:${key}`, JSON.stringify(value)) } catch { /* spazio pieno: pazienza */ }
}
/** All'uscita si cancella tutto quello che è salvato sul telefono. */
export function clearLocalData() {
  for (const k of Object.keys(localStorage)) if (k.startsWith('accordia:')) localStorage.removeItem(k)
}
