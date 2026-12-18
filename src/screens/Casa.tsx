import { useState } from 'react'
import { House } from 'lucide-react'
import { Segmented } from '../components/ui'
import { Responsabilita } from './casa/Responsabilita'
import { Menu } from './casa/Menu'
import { Serata } from './casa/Serata'
import { Spesa } from './Spesa'

export type CasaView = 'responsabilita' | 'menu' | 'spesa' | 'serata'

export function Casa({ initial = 'responsabilita' }: { initial?: CasaView }) {
  const [view, setView] = useState<CasaView>(() => (sessionStorage.getItem('casa-view') as CasaView | null) ?? initial)
  const change = (v: CasaView) => { sessionStorage.setItem('casa-view', v); setView(v) }
  return (
    <div className="screen">
      <div className="screen-head">
        <h1><House size={26} /> Casa</h1>
      </div>
      <Segmented label="Sezione di Casa" value={view} onChange={change} options={[
        { id: 'responsabilita', label: 'Turni' },
        { id: 'menu', label: 'Menu' },
        { id: 'spesa', label: 'Spesa' },
        { id: 'serata', label: 'Serata' },
      ]} />
      {view === 'responsabilita' && <Responsabilita />}
      {view === 'menu' && <Menu />}
      {view === 'spesa' && <Spesa embedded />}
      {view === 'serata' && <Serata />}
    </div>
  )
}
