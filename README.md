# Accordia — Casa mia, regole nostre

App web installabile (PWA) per famiglie con figli dai 14 anni in su: scadenze, cose da firmare e pagare, lista della spesa e accordi di famiglia, condivisi tra genitori e ragazzi.

## Stato

**Fase 1 (in sviluppo, non ancora da consegnare alle famiglie):**
account, famiglia, inviti monouso, ruoli, PIN area genitori, Oggi, Settimana/Mese, cose da firmare o pagare, lista della spesa per reparti, accordi con storico versioni e "Parliamone" (risposta entro 24 ore), registro attività.

**Fase 2 (in sviluppo):** Scuola (verifiche, da studiare, da portare, firme; niente voti per scelta) e Casa (turni a rotazione calcolati dal server, menu della settimana proposto a turno dai ragazzi con cuori e "più amati", lista della spesa, serata a tema della domenica con archivio e voti da 1 a 5). Migrazione `20261218000002_fase2_scuola_casa.sql`, test in `supabase/tests/20_fase2_test.sql`.

**Fase 3 (in sviluppo):** Riordino lampo (timer misurato dal server, conferma del genitore, classifica per compito) e Soldi (paghetta con PIN, lavoretti concordati, rimborsi tra membri, risparmi, budget di famiglia solo genitori). Migrazione `20261218000003_fase3_riordino_soldi.sql`.

**Fase 4 (in sviluppo):** privacy e account: verifica in due passaggi per i genitori (l'area genitori richiede la sessione verificata), PIN dimenticato (si reimposta solo dopo aver rifatto l'accesso), scarica i miei dati / della famiglia (con PIN), elimina account / famiglia. Migrazione `20261218000004_fase4_privacy.sql`.

**Fasi successive:** Impostazioni e privacy (esporta/cancella dati, 2FA genitori), offline completo, notifiche. Lo schema di riferimento per queste sezioni è in `docs/` (da rivedere: ha buchi di sicurezza, vedi commit).

## Stack

- Front-end: Vite + React + TypeScript, PWA (`vite-plugin-pwa`)
- Back-end: Supabase (progetto `casa-mia-regole-nostre`, Francoforte, UE): Auth email/password, Postgres con Row Level Security
- Hosting: Vercel (header di sicurezza e CSP in `vercel.json`)

## Sicurezza in breve

- Ogni tabella ha `family_id` e RLS. `family_id` e autore li mette il server (trigger), non il browser.
- Un ragazzo vede solo le cose di famiglia e quelle che lo riguardano, mai quelle dei fratelli; non vede inviti né registro.
- Inviti: codice monouso di 10 caratteri, salvato solo come hash, scadenza da 1 ora a 7 giorni, revocabile, max 10 tentativi sbagliati l'ora per utente. I ragazzi entrano solo con invito e con almeno 14 anni dichiarati.
- PIN genitori verificato **nel database** (bcrypt), 5 errori = blocco 15 minuti, sblocco valido 10 minuti. Serve per inviti, rimozioni e accordi.
- Registro attività scritto solo dal server.
- Nel browser c'è solo la chiave pubblica di Supabase. La `service_role` non va mai nel codice né su Vercel lato client.

## Sviluppo

```bash
npm install
cp .env.example .env.local   # URL e chiave pubblica del progetto Supabase
npm run dev
```

### Test di sicurezza del database

Servono Postgres 15+ in locale. Lo script crea un finto ambiente Supabase, applica le migrazioni e simula due famiglie, genitori e ragazzi:

```bash
PGHOST=/tmp/pg PGPORT=5499 npm run test:db
```

## Da fare prima del lancio (non tecnico)

- Verifica del marchio "Accordia" nelle classi 9, 42, 41 (TMview / consulente).
- Informativa privacy e termini, consenso genitore per i minorenni, DPA con Supabase.
- Piani a pagamento: Supabase Pro e Vercel Pro (il piano gratuito Supabase si mette in pausa dopo una settimana di inattività).
