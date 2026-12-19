import { useFamily } from './family'

/**
 * Sezioni che ogni famiglia può accendere o spegnere. Oggi, Settimana, firme e pagamenti restano sempre.
 * "riordino" esiste ancora nel database ma è tolto dall'app (teneva i ragazzi al telefono): non compare nella scelta.
 * I testi sono tutti qui, così una traduzione futura tocca un solo file.
 */
export type SectionId = 'scuola' | 'spesa' | 'turni' | 'riordino' | 'menu' | 'serata' | 'soldi' | 'lavoretti' | 'regole' | 'parliamone'

export const SECTIONS: { id: SectionId; title: string; text: string; under?: SectionId }[] = [
  { id: 'spesa', title: 'Lista della spesa', text: 'Chiunque aggiunge, chi va al supermercato spunta.' },
  { id: 'turni', title: 'Turni di casa', text: 'Lavastoviglie, spazzatura… il turno gira da solo.' },
  { id: 'soldi', title: 'Soldi', text: 'Paghetta, risparmi e rimborsi.' },
  { id: 'lavoretti', title: 'Lavoretti pagati', text: 'Lavori extra, oltre ai turni, pagati a cifra decisa prima.', under: 'soldi' },
  { id: 'regole', title: 'Regole della casa', text: 'Un posto dove scriverle. Se ne parla a voce.' },
  { id: 'serata', title: 'Serata a tema', text: 'La domenica sera, organizzata a turno dai ragazzi.' },
  { id: 'menu', title: 'Menu della settimana', text: 'Per chi ama decidere prima cosa si mangia.' },
  { id: 'scuola', title: 'Scuola', text: 'Verifiche e compiti, se non vi basta l\u2019app della scuola.' },
  { id: 'parliamone', title: 'Proposte dei ragazzi', text: 'I ragazzi possono proporre di cambiare una regola dall\u2019app.' },
]

/** Uguale al valore di partenza nel database (migrazione 0008). */
export const DEFAULT_SECTIONS: SectionId[] = ['spesa', 'turni', 'serata', 'soldi', 'regole']

const HIDDEN: SectionId[] = ['riordino']
const SCHOOL_KINDS = ['verifica', 'studio', 'materiale']

export function useSections() {
  const { family } = useFamily()
  const on = new Set<SectionId>((family.sections ?? DEFAULT_SECTIONS) as SectionId[])
  const has = (id: SectionId): boolean => on.has(id) && !HIDDEN.includes(id) && (id !== 'lavoretti' || has('soldi'))
  /** Con Scuola spenta, verifiche, studio e materiale spariscono anche da Oggi e Settimana. */
  const showKind = (kind: string) => has('scuola') || !SCHOOL_KINDS.includes(kind)
  return { has, showKind }
}
