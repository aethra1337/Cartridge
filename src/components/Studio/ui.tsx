/** Small studio primitives: dropdown menu, toast and a two-thumb range. */
import { useEffect, useRef, type ReactNode } from 'react'
import { ChevronDown, ExternalLink, X } from 'lucide-react'

export function Menu({ label, icon, children }: { label: string; icon?: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const close = (event: Event) => {
      const menu = ref.current
      if (!menu?.open) return
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !menu.contains(event.target as Node)) menu.open = false
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', close)
    }
  }, [])
  return (
    <details className="menu" ref={ref}>
      <summary className="button button-light">
        {icon}
        {label}
        <ChevronDown size={13} />
      </summary>
      <div
        className="menu-list"
        onClick={(e) => {
          // Buttons act and close the menu; checkboxes keep it open.
          if ((e.target as HTMLElement).closest('button') && ref.current) ref.current.open = false
        }}
      >
        {children}
      </div>
    </details>
  )
}

export interface Notice {
  message: string
  url?: string
  type?: 'info' | 'success' | 'error'
  action?: { label: string; onClick: () => void }
}

export function Toast({ notice, onClose }: { notice: Notice; onClose: () => void }) {
  useEffect(() => {
    // Errors and anything with a follow-up stay until dismissed.
    if (notice.type === 'error' || notice.action || notice.url) return
    const id = window.setTimeout(onClose, 7000)
    return () => window.clearTimeout(id)
  }, [notice, onClose])
  return (
    <div className={`toast ${notice.type ?? 'info'}`} role={notice.type === 'error' ? 'alert' : 'status'}>
      <span>{notice.message}</span>
      {notice.action && (
        <button className="button button-accent" onClick={notice.action.onClick}>
          {notice.action.label}
        </button>
      )}
      {notice.url && (
        <a href={notice.url} target="_blank" rel="noreferrer">
          Spotify <ExternalLink size={12} />
        </a>
      )}
      <button className="icon-button" aria-label="Dismiss" onClick={onClose}>
        <X size={14} />
      </button>
    </div>
  )
}

export function DualRange({
  label,
  min,
  max,
  value,
  unit = '',
  onChange,
}: {
  label: string
  min: number
  max: number
  value: [number, number]
  unit?: string
  onChange: (low: number, high: number) => void
}) {
  const [low, high] = value
  const pct = (n: number) => ((Math.min(max, Math.max(min, n)) - min) / (max - min)) * 100
  return (
    <div className="slider-group">
      <div className="slider-header">
        <span>{label}</span>
        <strong>
          {low}–{high}
          {unit}
        </strong>
      </div>
      <div className="dual-range">
        <div className="dual-track">
          <div style={{ left: `${pct(low)}%`, right: `${100 - pct(high)}%` }} />
        </div>
        <input type="range" min={min} max={max} value={low} aria-label={`Min ${label}`} onChange={(e) => onChange(Math.min(Number(e.target.value), high), high)} />
        <input type="range" min={min} max={max} value={high} aria-label={`Max ${label}`} onChange={(e) => onChange(low, Math.max(Number(e.target.value), low))} />
      </div>
    </div>
  )
}
