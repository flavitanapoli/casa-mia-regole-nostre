import { tr } from './i18n'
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
  language?: 'it' | 'es'
}

export interface Family { id: string; name: string; sections?: string[]; country?: 'IT' | 'AR'; currency?: 'EUR' | 'ARS'; timezone?: string }

export type AgendaKind = 'impegno' | 'scadenza' | 'verifica' | 'altro' | 'materiale' | 'studio'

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
  subject: string | null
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
  { id: 'frutta_verdura', label: tr('Frutta e verdura') },
  { id: 'carne_pesce', label: tr('Carne e pesce') },
  { id: 'latte_uova', label: tr('Latte, uova, formaggi') },
  { id: 'pane_dispensa', label: tr('Pane e dispensa') },
  { id: 'surgelati', label: tr('Surgelati') },
  { id: 'bevande', label: tr('Bevande') },
  { id: 'casa_pulizia', label: tr('Casa e pulizia') },
  { id: 'igiene', label: tr('Igiene personale') },
  { id: 'altro', label: tr('Altro') },
]

export const KIND_LABEL: Record<AgendaKind, string> = {
  impegno: tr('Impegno'),
  scadenza: tr('Scadenza'),
  verifica: tr('Verifica'),
  altro: tr('Altro'),
  materiale: tr('Da portare'),
  studio: tr('Da studiare'),
}

export const MEMBER_COLORS = ['#ec4899', '#f97316', '#8b5cf6', '#eab308', '#22c55e', '#0ea5e9', '#ef4444', '#14b8a6']

export interface Responsibility {
  id: string
  title: string
  icon: string
  frequency: 'giornaliera' | 'settimanale'
  rotation: string[]
  rotation_start: string
  active: boolean
}

export interface ResponsibilityDone {
  id: string
  responsibility_id: string
  period_start: string
  member_id: string | null
  done_by: string | null
  done_at: string
}

export interface MenuEntry {
  id: string
  day: string
  meal: 'pranzo' | 'cena'
  dish: string
  notes: string | null
  created_by: string | null
}

export interface MenuLike { entry_id: string; member_id: string }

export interface ThemeNight {
  id: string
  night_on: string
  organizer_member_id: string | null
  theme: string
  menu: string
  budget_cents: number | null
  playlist: string
  film: string
  notes: string
  created_by: string | null
}

export interface ThemeVote { night_id: string; member_id: string; stars: number; comment: string | null }

export type TidyTask = Responsibility

export interface TidyRun {
  id: string
  task_id: string
  member_id: string
  started_at: string
  finished_at: string | null
  seconds: number | null
  status: 'in_corso' | 'in_attesa' | 'confermato' | 'respinto'
  decided_by: string | null
  decided_at: string | null
}

export interface Allowance { id: string; member_id: string; amount_cents: number; frequency: 'settimanale' | 'mensile'; notes: string | null }
export interface AllowancePayment { id: string; member_id: string; amount_cents: number; paid_on: string }
export interface ExtraJob {
  id: string; member_id: string; title: string; amount_cents: number
  status: 'proposto' | 'concordato' | 'fatto' | 'pagato' | 'rifiutato'; created_by: string | null; updated_at: string
}
export interface Reimbursement {
  id: string; debtor_id: string; creditor_id: string; title: string; amount_cents: number
  status: 'aperto' | 'saldato' | 'annullato'; created_by: string | null; created_at: string
}
export interface SavingsGoal { id: string; member_id: string; title: string; target_cents: number; saved_cents: number; done_at: string | null }
export interface Budget { id: string; title: string; monthly_cents: number; active: boolean }
export interface BudgetExpense { id: string; budget_id: string; amount_cents: number; spent_on: string; note: string | null; created_by: string | null }
