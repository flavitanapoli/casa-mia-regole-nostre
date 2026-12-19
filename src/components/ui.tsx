import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import { countdown } from '../lib/dates'
import type { Member } from '../lib/types'
import { tr } from '../lib/i18n'

export function Card({ title, icon, children, className = '', action }: {
  title?: string; icon?: ReactNode; children: ReactNode; className?: string; action?: ReactNode
}) {
  return (
    <section className={`card ${className}`}>
      {title && (
        <header className="card-head">
          <h2>{icon}<span>{title}</span></h2>
          {action}
        </header>
      )}
      {children}
    </section>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>
}

export function Countdown({ day }: { day: string }) {
  const c = countdown(day)
  return <span className={`pill pill-${c.tone}`}>{c.text}</span>
}

export function Who({ member, label }: { member?: Member; label?: string }) {
  if (!member) return <span className="who"><i className="dot dot-family" aria-hidden />{label ?? tr('Tutta la famiglia')}</span>
  return (
    <span className="who">
      <i className="dot" style={{ background: member.color }} aria-hidden />
      {label ?? member.display_name}
    </span>
  )
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    ref.current?.querySelector<HTMLElement>('input,textarea,select,button')?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey); prev?.focus() }
  }, [onClose])
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} ref={ref} onClick={(e) => e.stopPropagation()}>
        <header className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label={tr('Chiudi')}><X size={22} /></button>
        </header>
        {children}
      </div>
    </div>
  )
}

export function ErrorNote({ text }: { text: string | null }) {
  if (!text) return null
  return <p className="error" role="alert">{text}</p>
}

export function Segmented<T extends string>({ value, options, onChange, label, wrap }: {
  value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; label: string; wrap?: boolean
}) {
  return (
    <div className={wrap ? 'segmented wrap' : 'segmented'} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id}
          className={value === o.id ? 'on' : ''} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
