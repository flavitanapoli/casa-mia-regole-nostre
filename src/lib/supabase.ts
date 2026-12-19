import { tr } from './i18n'
import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

export const configured = Boolean(url && key)

// Solo la chiave pubblica sta nel browser: la sicurezza la fanno le regole RLS nel database.
export const supabase = createClient(url ?? 'http://localhost', key ?? 'missing', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
})

/** Traduce gli errori in frasi leggibili, senza dettagli tecnici. */
export function errorText(e: unknown): string {
  const msg = (e as { message?: string })?.message ?? String(e)
  const map: [RegExp, string][] = [
    [/Invalid login credentials/i, tr('Email o password non corretti.')],
    [/Email not confirmed/i, tr('Conferma prima la tua email: controlla la posta.')],
    [/User already registered/i, tr('Esiste già un account con questa email.')],
    [/rate limit|too many/i, tr('Troppi tentativi. Aspetta qualche minuto e riprova.')],
    [/Password should be/i, tr('La password è troppo debole.')],
    [/row-level security|permission denied/i, tr('Non hai il permesso per questa azione.')],
    [/Failed to fetch|NetworkError/i, tr('Sei offline o la connessione è instabile.')],
    [/not authorized|email_address_not_authorized/i, tr('In questo periodo di prova non possiamo mandare email a questo indirizzo. Scrivi a chi ti ha dato Accordia.')],
    [/Invalid TOTP|invalid code|expired/i, tr('Codice non valido o scaduto.')],
    [/AAL2 (session )?(is )?required|aal2/i, tr('Serve il codice della verifica in due passaggi.')],
  ]
  for (const [re, text] of map) if (re.test(msg)) return text
  // Gli errori del database sono scritti in italiano: se c'è la traduzione, la uso.
  return tr(msg)
}
