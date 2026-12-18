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
    [/Invalid login credentials/i, 'Email o password non corretti.'],
    [/Email not confirmed/i, 'Conferma prima la tua email: controlla la posta.'],
    [/User already registered/i, 'Esiste già un account con questa email.'],
    [/rate limit|too many/i, 'Troppi tentativi. Aspetta qualche minuto e riprova.'],
    [/Password should be/i, 'La password è troppo debole.'],
    [/row-level security|permission denied/i, 'Non hai il permesso per questa azione.'],
    [/Failed to fetch|NetworkError/i, 'Sei offline o la connessione è instabile.'],
    [/not authorized|email_address_not_authorized/i, 'In questo periodo di prova non possiamo mandare email a questo indirizzo. Scrivi a chi ti ha dato Accordia.'],
    [/Invalid TOTP|invalid code|expired/i, 'Codice non valido o scaduto.'],
    [/AAL2 (session )?(is )?required|aal2/i, 'Serve il codice della verifica in due passaggi.'],
  ]
  for (const [re, text] of map) if (re.test(msg)) return text
  return msg
}
