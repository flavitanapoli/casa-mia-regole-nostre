import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { Sun, CalendarDays, GraduationCap, House, Wallet, ScrollText, Plus, WifiOff } from 'lucide-react'
import { DEFAULT_SECTIONS, type SectionId } from './lib/sections'
import { supabase, configured } from './lib/supabase'
import { FamilyProvider, useLoadFamily } from './lib/family'
import { ParentAreaProvider } from './components/ParentArea'
import { AddSheet } from './components/AddSheet'
import { Auth } from './screens/Auth'
import { Onboarding } from './screens/Onboarding'
import { Oggi } from './screens/Oggi'
import { Settimana } from './screens/Settimana'
import { Scuola } from './screens/Scuola'
import { Casa } from './screens/Casa'
import type { CasaView } from './screens/Casa'
import { Soldi } from './screens/Soldi'
import { Accordi } from './screens/Accordi'
import { Famiglia } from './screens/Famiglia'
import type { Prefs } from './screens/Famiglia'
import { APP_NAME } from './config'
import { MfaChallenge } from './components/Security'
import { clearLocalData, flush, usePendingCount } from './lib/offline'
import { tr } from './lib/i18n'

export type Tab = 'oggi' | 'settimana' | 'scuola' | 'casa' | 'soldi' | 'accordi' | 'famiglia'
// Famiglia si apre toccando il nome della famiglia in alto.
const TABS: { id: Tab; label: string; icon: typeof Sun }[] = [
  { id: 'oggi', label: tr('Oggi'), icon: Sun },
  { id: 'settimana', label: tr('Settimana'), icon: CalendarDays },
  { id: 'scuola', label: tr('Scuola'), icon: GraduationCap },
  { id: 'casa', label: tr('Casa'), icon: House },
  { id: 'soldi', label: tr('Soldi'), icon: Wallet },
  { id: 'accordi', label: tr('Regole'), icon: ScrollText },
]

const CASA_SECTIONS: SectionId[] = ['turni', 'menu', 'spesa', 'serata']
/** Quali schede in basso mostrare, secondo le sezioni accese dalla famiglia. */
function visibleTabs(sections: string[] | undefined) {
  const on = new Set<string>(sections ?? DEFAULT_SECTIONS)
  return TABS.filter((t) =>
    t.id === 'scuola' ? on.has('scuola')
      : t.id === 'soldi' ? on.has('soldi')
      : t.id === 'accordi' ? on.has('regole')
      : t.id === 'casa' ? CASA_SECTIONS.some((s) => on.has(s))
      : true)
}

function readInvite(): string | null {
  const code = new URLSearchParams(window.location.search).get('invito')
  return code && /^[A-Za-z0-9-]{6,20}$/.test(code) ? code.toUpperCase() : null
}

function usePrefs(): [Prefs, (p: Prefs) => void] {
  const [prefs, setPrefs] = useState<Prefs>(() => {
    try { return { bigText: false, highContrast: false, ...JSON.parse(localStorage.getItem('prefs') ?? '{}') } }
    catch { return { bigText: false, highContrast: false } }
  })
  useEffect(() => {
    localStorage.setItem('prefs', JSON.stringify(prefs))
    document.documentElement.classList.toggle('big-text', prefs.bigText)
    document.documentElement.classList.toggle('high-contrast', prefs.highContrast)
  }, [prefs])
  return [prefs, setPrefs]
}

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false)
    window.addEventListener('online', on); window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])
  return online
}

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [recovering, setRecovering] = useState(false)
  const [needMfa, setNeedMfa] = useState(false)
  const inviteCode = useMemo(readInvite, [])
  const [prefs, setPrefs] = usePrefs()
  const online = useOnline()
  const pending = usePendingCount()
  const [syncNote, setSyncNote] = useState<string | null>(null)
  // Appena torna la rete, mando le modifiche fatte offline.
  useEffect(() => {
    if (!online || !session) return
    void flush().then((rejected) => {
      if (rejected) setSyncNote(rejected === 1 ? tr('1 modifica fatta senza rete non è stata salvata (forse qualcun altro aveva già cambiato quella cosa).') : tr('{0} modifiche fatte senza rete non sono state salvate (forse qualcun altro aveva già cambiato quella cosa).', rejected))
    })
  }, [online, session])

  useEffect(() => {
    if (!configured) return
    // Verifica in due passaggi: si chiede il codice all'accesso (non quando si rifà la password dentro l'app).
    const checkMfa = async () => {
      const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
      setNeedMfa(data?.nextLevel === 'aal2' && data.currentLevel !== 'aal2')
    }
    let hadSession = false
    void supabase.auth.getSession().then(async ({ data }) => {
      if (data.session) { hadSession = true; await checkMfa() }
      setSession(data.session)
    })
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecovering(true)
      if (event === 'SIGNED_IN' && !hadSession) void checkMfa()
      if (event === 'MFA_CHALLENGE_VERIFIED') setNeedMfa(false)
      if (event === 'SIGNED_OUT') { setNeedMfa(false); clearLocalData() }
      hadSession = Boolean(s)
      setSession(s)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  if (!configured) {
    return <div className="auth"><div className="card"><h2>{APP_NAME}</h2><p>{tr('Manca la configurazione di Supabase: copia')}{' '}<code>.env.example</code> {tr('in')}{' '}<code>.env.local</code> {tr('e inserisci URL e chiave pubblica.')}</p></div></div>
  }
  if (session === undefined) return <div className="splash" aria-busy="true">{tr('Carico…')}</div>

  return (
    <>
      {!online && <div className="offline" role="status"><WifiOff size={16} /> {tr('Sei senza rete: vedi l\'ultima versione salvata.')}{' '}{pending > 0 ? (pending === 1 ? tr('1 modifica partirà appena torna la connessione.') : tr('{0} modifiche partiranno appena torna la connessione.', pending)) : tr('Puoi spuntare e aggiungere alla spesa: si salva appena torna la connessione.')}</div>}
      {syncNote && <div className="offline" role="status">{syncNote} <button className="link light" onClick={() => setSyncNote(null)}>{tr('Ok')}</button></div>}
      {recovering ? <Auth initialMode="newpass" />
        : !session ? <Auth inviteCode={inviteCode} />
        : needMfa ? <MfaChallenge onDone={() => setNeedMfa(false)} />
        : <Signed key={session.user.id} userId={session.user.id} inviteCode={inviteCode} prefs={prefs} setPrefs={setPrefs} />}
    </>
  )
}

function Signed({ userId, inviteCode, prefs, setPrefs }: { userId: string; inviteCode: string | null; prefs: Prefs; setPrefs: (p: Prefs) => void }) {
  const { me, family, members, loading, reload } = useLoadFamily(userId)
  const [tab, setTab] = useState<Tab>('oggi')
  const [casaView, setCasaView] = useState<CasaView>('home')
  const [navCount, setNavCount] = useState(0)
  // Toccare una sezione riparte sempre dalla sua pagina iniziale.
  const go = useCallback((t: Tab, view?: CasaView) => {
    setCasaView(view ?? 'home'); setTab(t); setNavCount((n) => n + 1); window.scrollTo(0, 0)
  }, [])
  const [adding, setAdding] = useState(false)
  const memberById = useCallback((id: string | null | undefined) => members.find((m) => m.id === id), [members])

  // Se i membri cambiano (nuovo ingresso, rimozione) ricarico.
  useEffect(() => {
    if (!family) return
    const ch = supabase.channel(`members-${family.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'members', filter: `family_id=eq.${family.id}` }, () => void reload())
      .subscribe()
    return () => { void supabase.removeChannel(ch) }
  }, [family, reload])

  if (loading) return <div className="splash" aria-busy="true">{tr('Carico…')}</div>
  if (!me || !family) return <Onboarding inviteCode={inviteCode} onDone={reload} onLogout={() => supabase.auth.signOut()} />

  const value = { me, family, members, isParent: me.role === 'parent', memberById, reload }
  const tabs = visibleTabs(family.sections)
  // Se una sezione viene spenta mentre la si guarda, si torna a Oggi.
  const current: Tab = tab === 'famiglia' || tabs.some((t) => t.id === tab) ? tab : 'oggi'

  return (
    <FamilyProvider value={value}>
      <ParentAreaProvider>
        <div className="app">
          <header className="familybar">
            <button className="familybar-btn" onClick={() => go('famiglia')} aria-label={tr('Famiglia {0}: apri', family.name)}>
              <span className="familybar-title">
                <span className="familybar-name">{family.name}</span>
                <span className="familybar-hint">{tr('Famiglia e impostazioni ›')}</span>
              </span>
              <span className="familybar-people" aria-hidden>
                {members.map((m) => (
                  <i key={m.id} className="avatar sm" style={{ background: m.color }} title={m.display_name}>{m.display_name.slice(0, 1).toUpperCase()}</i>
                ))}
              </span>
            </button>
            <span className="familybar-me">{me.display_name} · {me.role === 'parent' ? tr('genitore') : tr('ragazzo/a')}</span>
          </header>
          <main id="main">
            {current === 'oggi' && <Oggi go={go} />}
            {current === 'settimana' && <Settimana />}
            {current === 'scuola' && <Scuola />}
            {current === 'casa' && <Casa key={navCount} initial={casaView} />}
            {current === 'soldi' && <Soldi />}
            {current === 'accordi' && <Accordi />}
            {current === 'famiglia' && <Famiglia prefs={prefs} setPrefs={setPrefs} />}
          </main>
          {(current === 'oggi' || current === 'settimana') && (
            <button className="fab" onClick={() => setAdding(true)} aria-label={tr('Aggiungi')}><Plus size={26} /><span>{tr('Aggiungi')}</span></button>
          )}
          <nav className="tabbar" aria-label={tr('Sezioni')}>
            {tabs.map(({ id, label, icon: Icon }) => (
              <button key={id} className={current === id ? 'on' : ''} aria-current={current === id ? 'page' : undefined} onClick={() => go(id)}>
                <Icon size={22} aria-hidden /><span>{label}</span>
              </button>
            ))}
          </nav>
          {adding && <AddSheet onClose={() => setAdding(false)} />}
        </div>
      </ParentAreaProvider>
    </FamilyProvider>
  )
}
