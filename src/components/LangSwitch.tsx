import { LANGS, lang, setLang, type Lang } from '../lib/i18n'
import { supabase } from '../lib/supabase'

/** Scelta della lingua (bandierine). Se c'è un account, la lingua va anche al server (per i promemoria). */
export function LangSwitch({ signedIn = false }: { signedIn?: boolean }) {
  async function choose(next: Lang) {
    if (next === lang) return
    if (signedIn) await supabase.rpc('set_my_language', { p_lang: next })
    setLang(next)
  }
  return (
    <div className="lang-switch" role="radiogroup" aria-label="Lingua / Idioma">
      {LANGS.map((l) => (
        <button key={l.id} type="button" role="radio" aria-checked={lang === l.id}
          className={lang === l.id ? 'lang on' : 'lang'} onClick={() => void choose(l.id)}>
          <span aria-hidden>{l.flag}</span> {l.label}
        </button>
      ))}
    </div>
  )
}
