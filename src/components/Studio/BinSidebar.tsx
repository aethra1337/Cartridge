import { useMemo, useState, type Dispatch, type SetStateAction } from 'react'
import { Layers, Search } from 'lucide-react'
import { useLang, useT } from '../../lib/i18n'
import type { OYMBin, OYMCategory } from '../../lib/oym/bins'
import { binKey, toggleBin, type AdvancedFilters } from '../../lib/oym/filters'
import { genreLabel } from '../../lib/oym/genres'
import { createCustomBin, MAX_CUSTOM_BINS } from '../../lib/studio/customBins'
import { listTags, type TagMap } from '../../lib/studio/tags'
import type { CustomBinRule } from '../../lib/types'

/** Category picker and the bins of the chosen category. */
export default function BinSidebar({
  bins: allOYMBins,
  binName,
  trackCount,
  genresMissing,
  activeCategory,
  setActiveCategory,
  activeBinId,
  setActiveBinId,
  open: binsOpen,
  setOpen: setBinsOpen,
  advanced,
  setAdvanced,
  tags,
  onDeleteTag: removeTagEverywhere,
  customBins,
  setCustomBins,
  onSaveBin: saveBinAsPlaylist,
}: {
  bins: Record<OYMCategory, OYMBin[]>
  binName: (bin: OYMBin) => string
  trackCount: number
  genresMissing: boolean
  activeCategory: OYMCategory
  setActiveCategory: (category: OYMCategory) => void
  activeBinId: string
  setActiveBinId: Dispatch<SetStateAction<string>>
  open: boolean
  setOpen: (open: boolean) => void
  advanced: AdvancedFilters
  setAdvanced: Dispatch<SetStateAction<AdvancedFilters>>
  tags: TagMap
  onDeleteTag: (name: string) => void
  customBins: CustomBinRule[]
  setCustomBins: Dispatch<SetStateAction<CustomBinRule[]>>
  onSaveBin: (bin: OYMBin) => void
}) {
  const t = useT()
  const { lang } = useLang()
  const [binSearch, setBinSearch] = useState('')
  const [binSort, setBinSort] = useState<'count' | 'name'>('count')
  const [customLabel, setCustomLabel] = useState('')
  const [customKeywords, setCustomKeywords] = useState('')

  const addCustomBin = () => {
    const rule = createCustomBin(customLabel, customKeywords)
    if (!rule || customBins.length >= MAX_CUSTOM_BINS) return
    setCustomBins((current) => [...current, rule])
    setCustomLabel('')
    setCustomKeywords('')
  }
  const deleteCustomBin = (id: string) => {
    setCustomBins((current) => current.filter((rule) => rule.id !== id))
    setActiveBinId((current) => (current === id ? 'all' : current))
  }

  // Current category bins
  const currentCategoryBins = useMemo(() => {
    const base = allOYMBins[activeCategory] || []
    const list = binSort === 'name' ? [...base].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })) : base
    if (!binSearch.trim()) return list
    const q = binSearch.toLowerCase()
    return list.filter((b) => b.label.toLowerCase().includes(q) || genreLabel(b.label, lang).toLowerCase().includes(q))
  }, [allOYMBins, activeCategory, binSearch, binSort, lang])

  return (
    <aside className={`sidebar ${binsOpen ? 'open' : ''}`}>
      {/* Category Selector (Genres, Moods, Styles, Decades, Added, Popularity, Duration) */}
      <div className="dimension-selector">
        <div className="sidebar-heading">
          <span>ORGANIZE CATEGORIES</span>
          <Layers size={13} />
        </div>
        <div className="dimension-pills">
          {(
            [
              { id: 'genres', label: 'Genres', count: allOYMBins.genres.length },
              { id: 'families', label: 'Families', count: allOYMBins.families.length },
              { id: 'artists', label: 'Artists', count: allOYMBins.artists.length },
              { id: 'years', label: 'Years', count: allOYMBins.years.length },
              { id: 'tempo', label: 'Tempo', count: allOYMBins.tempo.length },
              { id: 'moods', label: 'Moods', count: allOYMBins.moods.length },
              { id: 'styles', label: 'Styles', count: allOYMBins.styles.length },
              { id: 'decades', label: 'Decades', count: allOYMBins.decades.length },
              { id: 'added', label: 'Added', count: allOYMBins.added.length },
              { id: 'popularity', label: 'Popularity', count: allOYMBins.popularity.length },
              { id: 'duration', label: 'Duration', count: allOYMBins.duration.length },
              { id: 'sources', label: 'Sources', count: allOYMBins.sources.length },
              { id: 'custom', label: 'Custom', count: allOYMBins.custom.length },
              { id: 'tags', label: 'Tags', count: allOYMBins.tags.length },
            ] as const
          ).filter((cat) => !(genresMissing && cat.id === 'genres') && (cat.count > 0 || cat.id === 'custom' || cat.id === 'tags' || cat.id === activeCategory)).map((cat) => (
            <button
              key={cat.id}
              className={`dimension-btn ${activeCategory === cat.id ? 'active' : ''}`}
              onClick={() => {
                setActiveCategory(cat.id)
                setBinSearch('')
              }}
            >
              <span>{cat.label}</span>
              <small>{cat.count}</small>
            </button>
          ))}
        </div>
      </div>

      {/* Bins List */}
      <div className="bins-header">
        <span>
          {activeCategory} ({currentCategoryBins.length})
        </span>
        <button onClick={() => setBinSort((v) => (v === 'count' ? 'name' : 'count'))}>
          {binSort === 'count' ? t('sortCount') : t('sortName')} ⇅
        </button>
      </div>

      {activeCategory === 'custom' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
          <input
            className="source-input"
            placeholder={t('customLabelPh')}
            value={customLabel}
            maxLength={40}
            onChange={(e) => setCustomLabel(e.target.value)}
          />
          <input
            className="source-input"
            placeholder={t('customKeywordsPh')}
            value={customKeywords}
            onChange={(e) => setCustomKeywords(e.target.value)}
          />
          <button
            className="button button-accent"
            disabled={!customLabel.trim() || !customKeywords.trim() || customBins.length >= MAX_CUSTOM_BINS}
            onClick={addCustomBin}
          >
            + {t('customAdd')}
          </button>
          {customBins.length === 0 && <span className="plot-hint">{t('customEmpty')}</span>}
        </div>
      )}

      {activeCategory === 'tags' && listTags(tags).length === 0 && <p className="plot-hint">{t('tagsEmpty')}</p>}

      <div className="bin-search">
        <Search size={13} className="bin-search-icon" />
        <input
          placeholder={`Filter ${activeCategory}...`}
          value={binSearch}
          onChange={(e) => setBinSearch(e.target.value)}
        />
      </div>

      <div className="bin-list">
        {/* All Tracks Bin */}
        <button
          className={`bin ${activeBinId === 'all' ? 'active' : ''}`}
          onClick={() => {
            setActiveBinId('all')
            setBinsOpen(false)
          }}
        >
          <div className="bin-title">
            <span className="bin-name">Your Saved Tracks</span>
            <span className="bin-desc">Entire library</span>
          </div>
          <span className="bin-count">{trackCount}</span>
        </button>

        {/* Dynamic OYM Bins */}
        {currentCategoryBins.map((bin) => (
          <div
            key={bin.id}
            className={`bin ${activeBinId === bin.id ? 'active' : ''}`}
            onClick={() => {
              setActiveBinId(bin.id)
              setBinsOpen(false)
            }}
          >
            <div className="bin-title">
              <span className="bin-name">{binName(bin)}</span>
              <span className="bin-desc">
                {bin.trackCount} tracks / {bin.artistCount} artists
              </span>
            </div>
            <div className="bin-meta">
              {(['include', 'exclude'] as const).map((mode) => (
                <button
                  key={mode}
                  className={`bin-action-btn ${advanced[mode].includes(binKey(bin)) ? 'on' : ''}`}
                  title={t(mode === 'include' ? 'includeBin' : 'excludeBin')}
                  onClick={(e) => {
                    e.stopPropagation()
                    setAdvanced((current) => toggleBin(current, binKey(bin), mode))
                  }}
                >
                  {mode === 'include' ? '+' : '−'}
                </button>
              ))}
              {bin.category === 'custom' && (
                <button
                  className="bin-action-btn"
                  title={t('customDelete')}
                  onClick={(e) => {
                    e.stopPropagation()
                    deleteCustomBin(bin.id)
                  }}
                >
                  ×
                </button>
              )}
              {bin.category === 'tags' && (
                <button
                  className="bin-action-btn"
                  title={t('deleteTag')}
                  onClick={(e) => {
                    e.stopPropagation()
                    removeTagEverywhere(bin.label)
                  }}
                >
                  ×
                </button>
              )}
              <button
                className="bin-action-btn"
                title={`Create "${bin.label}" playlist on Spotify`}
                onClick={(e) => {
                  e.stopPropagation()
                  saveBinAsPlaylist(bin)
                }}
              >
                ♫
              </button>
              <span className="bin-count">{bin.trackCount}</span>
            </div>
          </div>
        ))}
      </div>
    </aside>
  )
}
