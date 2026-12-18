import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { supabase } from './supabase'
import type { Family, Member } from './types'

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
  if (!v) throw new Error('useFamily fuori dal provider')
  return v
}

export function FamilyProvider({ value, children }: { value: FamilyState; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

/** Carica il proprio profilo membro, la famiglia e gli altri membri. */
export function useLoadFamily(userId: string) {
  const [state, setState] = useState<{ me: Member | null; family: Family | null; members: Member[]; loading: boolean }>(
    { me: null, family: null, members: [], loading: true },
  )
  const load = useCallback(async () => {
    const { data: members } = await supabase.from('members').select('*').order('created_at')
    const me = (members ?? []).find((m) => m.user_id === userId) ?? null
    let family: Family | null = null
    if (me) {
      const { data } = await supabase.from('families').select('id,name').eq('id', me.family_id).single()
      family = data
    }
    setState({ me, family, members: members ?? [], loading: false })
  }, [userId])
  useEffect(() => { void load() }, [load])
  return { ...state, reload: load }
}

/**
 * Legge una tabella della famiglia e si aggiorna in tempo reale.
 * Le regole RLS nel database decidono cosa arriva: qui non si filtra per sicurezza.
 */
export function useLive<T>(table: string, familyId: string, order: { column: string; ascending?: boolean }[] = []) {
  const [rows, setRows] = useState<T[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const orderKey = JSON.stringify(order)
  const orderRef = useRef(order)
  orderRef.current = order

  const load = useCallback(async () => {
    let q = supabase.from(table).select('*')
    for (const o of orderRef.current) q = q.order(o.column, { ascending: o.ascending ?? true })
    const { data, error } = await q
    if (error) setError(error.message)
    else { setRows((data ?? []) as T[]); setError(null) }
    setLoading(false)
  }, [table, orderKey]) // eslint-disable-line react-hooks/exhaustive-deps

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
