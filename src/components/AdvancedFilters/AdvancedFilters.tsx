import { X } from 'lucide-react'
import { useLang, useT } from '../../lib/i18n'
import type { OYMBin } from '../../lib/oym/bins'
import { RANGE_FIELDS, toggleBin, type AdvancedFilters, type Range, type RangeKey } from '../../lib/oym/filters'
import { genreLabel } from '../../lib/oym/genres'

type Props = {
  filters: AdvancedFilters
  onChange: (next: AdvancedFilters) => void
}

/** Chips for the bins combined into the current view. */
export function BinChips({ filters, bins, onChange }: Props & { bins: Map<string, OYMBin> }) {
  const t = useT()
  const { lang } = useLang()
  if (!filters.include.length && !filters.exclude.length) return null
  const chip = (key: string, mode: 'include' | 'exclude') => {
    const bin = bins.get(key)
    const label = bin ? (bin.category === 'genres' ? genreLabel(bin.label, lang) : bin.label) : key
    return (
      <button key={key} className={`filter-chip ${mode}`} onClick={() => onChange(toggleBin(filters, key, mode))}>
        {mode === 'include' ? '+' : '−'} {label} <X size={11} />
      </button>
    )
  }
  return (
    <div className="filter-chips">
      {filters.include.length > 1 && (
        <select
          className="source-select"
          value={filters.match}
          onChange={(e) => onChange({ ...filters, match: e.target.value as 'any' | 'all' })}
        >
          <option value="any">{t('matchAny')}</option>
          <option value="all">{t('matchAll')}</option>
        </select>
      )}
      {filters.include.map((key) => chip(key, 'include'))}
      {filters.exclude.map((key) => chip(key, 'exclude'))}
    </div>
  )
}

export function RangeFilters({ filters, onChange }: Props) {
  const t = useT()
  const setRange = (key: RangeKey, side: keyof Range, raw: string) => {
    const current = filters.ranges[key] ?? { min: null, max: null }
    const value = raw === '' || !Number.isFinite(Number(raw)) ? null : Number(raw)
    onChange({ ...filters, ranges: { ...filters.ranges, [key]: { ...current, [side]: value } } })
  }
  return (
    <div className="filter-sliders-grid">
      {RANGE_FIELDS.map((field) => (
        <div className="slider-group" key={field.key}>
          <div className="slider-header">
            <span>{field.label.toUpperCase()}</span>
          </div>
          <div className="range-inputs">
            {(['min', 'max'] as const).map((side) => (
              <input
                key={side}
                type="number"
                min={field.min}
                max={field.max}
                placeholder={side}
                aria-label={`${side} ${field.label}`}
                value={filters.ranges[field.key]?.[side] ?? ''}
                onChange={(e) => setRange(field.key, side, e.target.value)}
              />
            ))}
          </div>
        </div>
      ))}
      <div className="slider-group">
        <div className="slider-header">
          <span>EXPLICIT</span>
        </div>
        <select
          className="source-select"
          value={filters.explicit}
          onChange={(e) => onChange({ ...filters, explicit: e.target.value as AdvancedFilters['explicit'] })}
        >
          <option value="all">{t('explicitAll')}</option>
          <option value="clean">{t('explicitClean')}</option>
          <option value="explicit">{t('explicitOnly')}</option>
        </select>
      </div>
    </div>
  )
}
