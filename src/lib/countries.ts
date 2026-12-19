import { tr } from './i18n'

/** Paesi in cui si può usare Accordia: decidono moneta e fuso orario dei promemoria. */
export const COUNTRIES: { id: 'IT' | 'AR'; label: string }[] = [
  { id: 'IT', label: tr('🇮🇹 Italia') },
  { id: 'AR', label: tr('🇦🇷 Argentina') },
]
