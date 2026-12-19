import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { supabase } from './supabase'
import type { Family, Member } from './types'
import { readCache, writeCache } from './offline'
import { tr, lang } from './i18n'
import { setCurrency } from './dates'

interface FamilyState {
  me: Member
  family: Family
  members: Member[]
  isParent: boolean
  memberById: (id: string | null | undefined) => Member | undefined
  reload: () => Promise<void>
}

const Ctx = createContext<FamilyState | null>(null)

export function useFamily(): FamilyState {
  const v = useContext(Ctx)
  if (!v) throw new Error(tr('useFamily fuori dal provider'))
  return v
}

export function FamilyProvider({ value, children }: { value: FamilyState; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

/** Carica il proprio profilo membro, la famiglia e gli altri membri. */
export function useLoadFamily(userId: string) {
  type S = { me: Member | null; family: Family | null; members: Member[]; loading: boolean }
  const [state, setState] = useState<S>(() => {
    const c = readCache<Omit<S, 'loading'>>(`family:${userId}`)
    setCurrency(c?.family?.currency)
    return c?.me ? { ...c, loading: false } : { me: null, family: null, members: [], loading: true }
  })
  const load = useCallback(async () => {
    const { data: members, error } = await supabase.from('members').select('*').order('created_at')
    if (error) {
      // Senza rete: resto su quello che ho salvato sul telefono
      setState((s) => ({ ...s, loading: false }))
      return
    }
    const me = (members ?? []).find((m) => m.user_id === userId) ?? null
    let family: Family | null = null
    if (me) {
      const { data } = await supabase.from('families').select('id,name,sections,country,currency,timezone').eq('id', me.family_id).single()
      family = data
    }
    setCurrency(family?.currency)
    // La lingua scelta su questo telefono vale; il server la tiene per i promemoria.
    if (me && me.language && me.language !== lang) void supabase.rpc('set_my_language', { p_lang: lang })
    const next = { me, family, members: members ?? [] }
    if (me && family) writeCache(`family:${userId}`, next)
    setState({ ...next, loading: false })
  }, [userId])
  useEffect(() => { void load() }, [load])
  return { ...state, reload: load }
}

/**
 * Legge una tabella della famiglia e si aggiorna in tempo reale.
 * Le regole RLS nel database decidono cosa arriva: qui non si filtra per sicurezza.
 */
export function useLive<T>(table: string, familyId: string, order: { column: string; ascending?: boolean }[] = []) {
  const cacheKey = `${familyId}:${table}`
  const [rows, setRows] = useState<T[]>(() => readCache<T[]>(cacheKey) ?? [])
  const [loading, setLoading] = useState(() => readCache<T[]>(cacheKey) == null)
  const [error, setError] = useState<string | null>(null)
  const orderKey = JSON.stringify(order)
  const orderRef = useRef(order)
  orderRef.current = order

  const load = useCallback(async () => {
    let q = supabase.from(table).select('*')
    for (const o of orderRef.current) q = q.order(o.column, { ascending: o.ascending ?? true })
    const { data, error } = await q
    if (error) setError(error.message)
    else { setRows((data ?? []) as T[]); setError(null); writeCache(cacheKey, data ?? []) }
    setLoading(false)
  }, [table, orderKey, cacheKey]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    void load()
    const ch = supabase
      .channel(`${table}-${familyId}-${Math.random().toString(36).slice(2, 8)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table, filter: `family_id=eq.${familyId}` }, () => void load())
      .subscribe()
    const onFocus = () => void load()
    window.addEventListener('focus', onFocus)
    window.addEventListener('online', onFocus)
    return () => {
      void supabase.removeChannel(ch)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('online', onFocus)
    }
  }, [table, familyId, load])

  return { rows, loading, error, reload: load, setRows }
}
