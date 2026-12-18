export type Role = 'parent' | 'teen'

export interface Member {
  id: string
  family_id: string
  user_id: string
  display_name: string
  role: Role
  birth_year: number | null
  color: string
  is_admin: boolean
}

export interface Family { id: string; name: string }

export type AgendaKind = 'impegno' | 'scadenza' | 'verifica' | 'altro'

export interface AgendaItem {
  id: string
  family_id: string
  title: string
  notes: string | null
  kind: AgendaKind
  day: string // YYYY-MM-DD
  at_time: string | null // HH:MM:SS
  concerns_member_id: string | null
  driver_member_id: string | null
  done: boolean
  created_by: string | null
}

export interface Paperwork {
  id: string
  title: string
  kind: 'firma' | 'pagamento'
  amount_cents: number | null
  due_on: string | null
  concerns_member_id: string | null
  done_at: string | null
  done_by: string | null
}

export type Department =
  | 'frutta_verdura' | 'carne_pesce' | 'latte_uova' | 'pane_dispensa'
  | 'surgelati' | 'bevande' | 'casa_pulizia' | 'igiene' | 'altro'

export interface ShoppingItem {
  id: string
  name: string
  department: Department
  checked: boolean
  created_by: string | null
}

export interface Agreement {
  id: string
  title: string
  what: string
  why: string
  consequences: string
  review_on: string | null
  concerns_member_id: string | null
  status: 'attivo' | 'archiviato'
  version: number
  updated_at: string
}

export interface AgreementVersion {
  id: string
  agreement_id: string
  version: number
  snapshot: Partial<Agreement>
  changed_at: string
}

export interface Proposal {
  id: string
  agreement_id: string | null
  proposed_by: string
  body: string
  status: 'aperta' | 'accettata' | 'rifiutata' | 'parliamone_a_voce'
  response: string | null
  responded_at: string | null
  respond_by: string
  created_at: string
}

export interface Invite {
  id: string
  role: Role
  display_name: string
  created_at: string
  expires_at: string
  used_at: string | null
  revoked_at: string | null
}

export interface AuditEntry {
  id: number
  actor_member_id: string | null
  action: string
  details: Record<string, unknown>
  created_at: string
}

export const DEPARTMENTS: { id: Department; label: string }[] = [
  { id: 'frutta_verdura', label: 'Frutta e verdura' },
  { id: 'carne_pesce', label: 'Carne e pesce' },
  { id: 'latte_uova', label: 'Latte, uova, formaggi' },
  { id: 'pane_dispensa', label: 'Pane e dispensa' },
  { id: 'surgelati', label: 'Surgelati' },
  { id: 'bevande', label: 'Bevande' },
  { id: 'casa_pulizia', label: 'Casa e pulizia' },
  { id: 'igiene', label: 'Igiene personale' },
  { id: 'altro', label: 'Altro' },
]

export const KIND_LABEL: Record<AgendaKind, string> = {
  impegno: 'Impegno',
  scadenza: 'Scadenza',
  verifica: 'Verifica',
  altro: 'Altro',
}

export const MEMBER_COLORS = ['#ec4899', '#f97316', '#8b5cf6', '#eab308', '#22c55e', '#0ea5e9', '#ef4444', '#14b8a6']
