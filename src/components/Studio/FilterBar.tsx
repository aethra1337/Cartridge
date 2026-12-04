import { useState } from 'react'
import { Link2, RefreshCw, Sliders, X } from 'lucide-react'
import { useT } from '../../lib/i18n'
import { activeFilterCount, type AdvancedFilters } from '../../lib/oym/filters'
import type { DEFAULT_SLIDERS } from '../../lib/studio/applyView'
import { COLUMNS } from '../../lib/studio/columns'
import type { SavedView } from '../../lib/studio/savedViews'
import type { Track } from '../../lib/types'
import { RangeFilters } from '../AdvancedFilters/AdvancedFilters'
import { DualRange, Menu } from './ui'

/** Search, range filters, columns, saved views and the averages of what is shown. */
export default function FilterBar({
  search,
  setSearch,
  showSliders,
  setShowSliders,
  sliders,
  setSliders,
  advanced,
  setAdvanced,
  hiddenColumns,
  onToggleColumn,
  hasPopularity,
  hasEstimates,
  hasMeasured,
  filtersApplied: isFiltersApplied,
  onReset: resetFilters,
  savedViews,
  onSaveView,
  onApplyView,
  onDeleteView,
  onSmartPlaylist,
  smartDisabled,
  tracks: filteredTracks,
}: {
  search: string
  setSearch: (value: string) => void
  showSliders: boolean
  setShowSliders: (open: boolean) => void
  sliders: typeof DEFAULT_SLIDERS
  setSliders: (next: typeof DEFAULT_SLIDERS) => void
  advanced: AdvancedFilters
  setAdvanced: (next: AdvancedFilters) => void
  hiddenColumns: string[]
  onToggleColumn: (name: string) => void
  hasPopularity: boolean
  hasEstimates: boolean
  hasMeasured: boolean
  filtersApplied: boolean
  onReset: () => void
  savedViews: SavedView[]
  /** False when the view could not be saved, so the typed name is kept. */
  onSaveView: (name: string) => boolean
  onApplyView: (id: string) => void
  onDeleteView: (id: string) => void
  onSmartPlaylist: (view: SavedView) => void
  smartDisabled: boolean
  tracks: Track[]
}) {
  const t = useT()
  const [viewName, setViewName] = useState('')
  const saveView = () => {
    if (onSaveView(viewName)) setViewName('')
  }
  const featureTracks = filteredTracks.filter((t) => t.audioFeatures)
  const avgBpm = featureTracks.length ? Math.round(featureTracks.reduce((sum, t) => sum + (t.audioFeatures?.tempo || 0), 0) / featureTracks.length) : null
  const avgEnergy = featureTracks.length ? Math.round((featureTracks.reduce((sum, t) => sum + (t.audioFeatures?.energy || 0), 0) / featureTracks.length) * 100) : null
  const avgValence = featureTracks.length ? Math.round((featureTracks.reduce((sum, t) => sum + (t.audioFeatures?.valence || 0), 0) / featureTracks.length) * 100) : null

  return (
    <>
      <div className="filter-bar-advanced">
        <div className="filter-row-top">
          <input
            id="studio-search"
            className="search-field"
            aria-label={t('searchCollection')}
            placeholder={`${t('searchPlaceholder')} (${t('shortcutsHint')})`}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button className="button button-light" onClick={() => setShowSliders(!showSliders)} aria-expanded={showSliders}>
            <Sliders size={13} /> {t('filtersBtn')}
            {activeFilterCount(advanced) > 0 ? ` (${activeFilterCount(advanced)})` : ''}
          </button>
          <Menu label={t('columns')}>
            {COLUMNS.filter(([name]) => name !== 'POP' || hasPopularity).map(([name]) => (
              <label key={name}>
                <input type="checkbox" checked={!hiddenColumns.includes(name)} onChange={() => onToggleColumn(name)} /> {name}
              </label>
            ))}
          </Menu>
          <div className="saved-view-form">
            <input placeholder={t('viewNamePh')} value={viewName} maxLength={60} onChange={(e) => setViewName(e.target.value)} />
            <button className="button button-light" disabled={!viewName.trim()} onClick={saveView} title={t('saveCurrentView')}>
              +
            </button>
          </div>
          {isFiltersApplied && (
            <button className="filter-reset-btn" onClick={resetFilters}>
              <X size={12} /> {t('resetFilters')}
            </button>
          )}
        </div>

        {savedViews.length > 0 && (
          <div className="saved-views">
            {savedViews.map((v) => (
              <span key={v.id} className="saved-view">
                <button onClick={() => onApplyView(v.id)}>{v.name}</button>
                <button
                  title={v.link ? `${t('updateSmart')}: ${v.link.playlistName}` : t('linkSmart')}
                  aria-label={v.link ? `${t('updateSmart')}: ${v.link.playlistName}` : t('linkSmart')}
                  disabled={smartDisabled}
                  onClick={() => onSmartPlaylist(v)}
                >
                  {v.link ? <RefreshCw size={11} /> : <Link2 size={11} />}
                </button>
                <button title={t('deleteView')} onClick={() => onDeleteView(v.id)}>
                  ×
                </button>
              </span>
            ))}
          </div>
        )}

        {showSliders && (
          <div className="filter-drawer">
            <div className="filter-sliders-grid">
              <DualRange label="BPM" min={50} max={210} value={[sliders.minBpm, sliders.maxBpm]} onChange={(a, b) => setSliders({ ...sliders, minBpm: a, maxBpm: b })} />
              <DualRange label="Energy" unit="%" min={0} max={100} value={[sliders.minEnergy, sliders.maxEnergy]} onChange={(a, b) => setSliders({ ...sliders, minEnergy: a, maxEnergy: b })} />
              <DualRange label="Valence" unit="%" min={0} max={100} value={[sliders.minValence, sliders.maxValence]} onChange={(a, b) => setSliders({ ...sliders, minValence: a, maxValence: b })} />
              <DualRange label="Danceability" unit="%" min={0} max={100} value={[sliders.minDance, sliders.maxDance]} onChange={(a, b) => setSliders({ ...sliders, minDance: a, maxDance: b })} />
              {hasPopularity && (
                <DualRange label="Popularity" min={0} max={100} value={[sliders.minPop, sliders.maxPop]} onChange={(a, b) => setSliders({ ...sliders, minPop: a, maxPop: b })} />
              )}
            </div>
            <RangeFilters filters={advanced} onChange={setAdvanced} />
          </div>
        )}
      </div>

      {hasEstimates && (
        <p className="estimate-note">
          ≈ {t('estimateNote')}
          {hasMeasured && ` ${t('measuredNote')}`}
        </p>
      )}

      {/* Insights Bar */}
      <div className="insights">
        <div>
          <span>TRACKS</span>
          <strong>{filteredTracks.length.toLocaleString()}</strong>
        </div>
        <div>
          <span>AVG BPM</span>
          <strong>{avgBpm ? `${avgBpm} BPM` : '—'}</strong>
        </div>
        <div>
          <span>AVG ENERGY</span>
          <strong>{avgEnergy ? `${avgEnergy}%` : '—'}</strong>
        </div>
        <div>
          <span>AVG VALENCE (MOOD)</span>
          <strong>{avgValence ? `${avgValence}%` : '—'}</strong>
        </div>
      </div>
    </>
  )
}
