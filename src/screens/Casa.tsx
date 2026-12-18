import { useState } from 'react'
import type { ReactNode } from 'react'
import { ChevronLeft, House, Repeat, Timer, Utensils, ShoppingCart, PartyPopper } from 'lucide-react'
import { Responsabilita } from './casa/Responsabilita'
import { Riordino } from './casa/Riordino'
import { Menu } from './casa/Menu'
import { Serata } from './casa/Serata'
import { Spesa } from './Spesa'

export type CasaView = 'home' | 'turni' | 'riordino' | 'menu' | 'spesa' | 'serata'

const TILES: { id: Exclude<CasaView, 'home'>; title: string; text: string; icon: ReactNode; color: string }[] = [
  { id: 'turni', title: 'Turni di casa', text: 'Chi fa cosa: lavastoviglie, spazzatura… girano da soli.', icon: <Repeat size={28} />, color: '#ffe4ef' },
  { id: 'riordino', title: 'Riordino lampo', text: 'Timer, conferma del genitore e classifica.', icon: <Timer size={28} />, color: '#ede9fe' },
  { id: 'menu', title: 'Menu della settimana', text: 'Cosa si mangia. Il cuore ai piatti preferiti.', icon: <Utensils size={28} />, color: '#ffedd5' },
  { id: 'spesa', title: 'Lista della spesa', text: 'Chiunque aggiunge, chi va al supermercato spunta.', icon: <ShoppingCart size={28} />, color: '#dcfce7' },
  { id: 'serata', title: 'Serata a tema', text: 'La domenica sera, organizzata a turno dai ragazzi.', icon: <PartyPopper size={28} />, color: '#fef3c7' },
]

/** Casa: una pagina di partenza con riquadri grandi, poi ogni sezione con il pulsante per tornare indietro. */
export function Casa({ initial = 'home' }: { initial?: CasaView }) {
  const [view, setView] = useState<CasaView>(initial)
  const tile = TILES.find((t) => t.id === view)

  if (!tile) {
    return (
      <div className="screen">
        <h1 className="title-row"><House size={26} /> Casa</h1>
        <div className="tiles">
          {TILES.map((t) => (
            <button key={t.id} className="tile" style={{ background: t.color }} onClick={() => { setView(t.id); window.scrollTo(0, 0) }}>
              <span className="tile-icon" aria-hidden>{t.icon}</span>
              <span className="tile-title">{t.title}</span>
              <span className="tile-text">{t.text}</span>
            </button>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="screen">
      <button className="back" onClick={() => setView('home')}><ChevronLeft size={20} /> Casa</button>
      <h1 className="title-row">{tile.title}</h1>
      {view === 'turni' && <Responsabilita />}
      {view === 'riordino' && <Riordino />}
      {view === 'menu' && <Menu />}
      {view === 'spesa' && <Spesa embedded />}
      {view === 'serata' && <Serata />}
    </div>
  )
}
