import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { visibleRange } from '../../lib/studio/virtual'

export function useMediaQuery(query: string) {
  const subscribe = useCallback(
    (notify: () => void) => {
      const list = window.matchMedia(query)
      list.addEventListener('change', notify)
      return () => list.removeEventListener('change', notify)
    },
    [query]
  )
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches)
}

/** Window a fixed-row-height list inside its own scroll container. */
export function useVirtualRows(count: number, rowHeight: number) {
  const [element, setElement] = useState<HTMLElement | null>(null)
  const [view, setView] = useState({ top: 0, height: 800 })

  useEffect(() => {
    if (!element) return
    const update = () => setView({ top: element.scrollTop, height: element.clientHeight || 800 })
    update()
    element.addEventListener('scroll', update, { passive: true })
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => {
      element.removeEventListener('scroll', update)
      observer.disconnect()
    }
  }, [element])

  return { ref: setElement, ...visibleRange(view.top, view.height, rowHeight, count) }
}

const COLUMNS_KEY = 'cartridge.columns.v1'

/** Table columns the viewer switched off; a per-browser convenience. */
export function useHiddenColumns() {
  const [hidden, setHidden] = useState<string[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(COLUMNS_KEY) || '[]')
      return Array.isArray(raw) ? raw : []
    } catch {
      return []
    }
  })
  const toggle = (name: string) => {
    const next = hidden.includes(name) ? hidden.filter((c) => c !== name) : [...hidden, name]
    setHidden(next)
    try {
      localStorage.setItem(COLUMNS_KEY, JSON.stringify(next))
    } catch {
      // per-viewer convenience only
    }
  }
  return [hidden, toggle] as const
}
