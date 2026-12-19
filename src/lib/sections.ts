import { useFamily } from './family'
import { tr } from './i18n'

/**
 * Sezioni che ogni famiglia può accendere o spegnere. Oggi, Settimana, firme e pagamenti restano sempre.
 * "riordino" esiste ancora nel database ma è tolto dall'app (teneva i ragazzi al telefono): non compare nella scelta.
 * I testi sono tutti qui, così una traduzione futura tocca un solo file.
 */
export type SectionId = 'scuola' | 'spesa' | 'turni' | 'riordino' | 'menu' | 'serata' | 'soldi' | 'lavoretti' | 'regole' | 'parliamone'

export const SECTIONS: { id: SectionId; title: string; text: string; under?: SectionId }[] = [
  { id: 'spesa', title: tr('Lista della spesa'), text: tr('Chiunque aggiunge, chi va al supermercato spunta.') },
  { id: 'turni', title: tr('Turni di casa'), text: tr('Lavastoviglie, spazzatura… il turno gira da solo.') },
  { id: 'soldi', title: tr('Soldi'), text: tr('Paghetta, risparmi e rimborsi.') },
  { id: 'lavoretti', title: tr('Lavoretti pagati'), text: tr('Lavori extra, oltre ai turni, pagati a cifra decisa prima.'), under: 'soldi' },
  { id: 'regole', title: tr('Regole della casa'), text: tr('Un posto dove scriverle. Se ne parla a voce.') },
  { id: 'serata', title: tr('Serata a tema'), text: tr('La domenica sera, organizzata a turno dai ragazzi.') },
  { id: 'menu', title: tr('Menu della settimana'), text: tr('Per chi ama decidere prima cosa si mangia.') },
  { id: 'scuola', title: tr('Scuola'), text: tr('Verifiche e compiti, se non vi basta l’app della scuola.') },
  { id: 'parliamone', title: tr('Proposte dei ragazzi'), text: tr('I ragazzi possono proporre di cambiare una regola dall’app.') },
]

/** Uguale al valore di partenza nel database (migrazione 0008). */
export const DEFAULT_SECTIONS: SectionId[] = ['spesa', 'turni', 'serata', 'soldi', 'regole']

/** In Argentina la paghetta fissa è rara (Flavita, 19/12): Soldi parte spenta, si può accendere. */
export const defaultSectionsFor = (country: 'IT' | 'AR'): SectionId[] =>
  country === 'AR' ? DEFAULT_SECTIONS.filter((s) => s !== 'soldi') : DEFAULT_SECTIONS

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
