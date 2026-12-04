import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  Check,
  Download,
  FileUp,
  Headphones,
  Layers,
  ListMusic,
  ListPlus,
  LogOut,
  Music2,
  Share2,
  Tag,
  Wand2,
  X,
} from 'lucide-react'
import { Menu, Toast, type Notice } from '../components/Studio/ui'
import { useHiddenColumns } from '../components/Studio/hooks'
import { getAccessToken, getValidAccessToken, loginWithSpotify, logout } from '../lib/spotify/auth'
import { clearLibrary, database } from '../lib/cache/database'
import { createPlaylist } from '../lib/spotify/api'
import { computeAllOYMBins, UNPLAYLISTED_BIN_ID, type OYMBin, type OYMCategory } from '../lib/oym/bins'
import { estimateAudioFeatures } from '../lib/oym/audioIntelligence'
import { buildDemoTracks } from '../lib/demo/tracks'
import { optimizeFlow } from '../lib/dj/flow'
import { LangToggle, useLang, useT } from '../lib/i18n'
import { EMPTY_FILTERS, activeFilterCount, indexBins, sanitizeFilters, type AdvancedFilters } from '../lib/oym/filters'
import { genreLabel } from '../lib/oym/genres'
import { BinChips } from '../components/AdvancedFilters/AdvancedFilters'
import { loadStudioState, saveStudioState, clearStudioState, MAX_PERSISTED_IDS } from '../lib/studio/persist'
import { buildViewSearch } from '../lib/studio/viewParams'
import { loadCustomBins, saveCustomBins } from '../lib/studio/customBins'
import { copyText } from '../lib/studio/clipboard'
import { exportBackup, importBackup } from '../lib/cache/backup'
import {
  createSavedView,
  loadSavedViews,
  saveSavedViews,
  sourceKey,
  MAX_SAVED_VIEWS,
  type SavedView,
} from '../lib/studio/savedViews'
import { deleteTag, loadTags, saveTags, type TagMap } from '../lib/studio/tags'
import {
  applyMeasured,
  decodeText,
  importMeasured,
  loadMeasured,
  saveMeasured,
  type MeasuredMap,
} from '../lib/studio/measured'
import { DEMO_MEASURED, DEMO_TAGS, demoBackend } from '../lib/demo/showcase'
import { queryTracks, resolveView, SORT_KEYS, type SortKey, DEFAULT_SLIDERS, type Sort } from '../lib/studio/applyView'
import { clearSnapshot, saveSnapshot } from '../lib/studio/librarySnapshot'
import { usePlayback } from '../components/Studio/usePlayback'
import { useLibrarySync } from '../components/Studio/useLibrarySync'
import { DEFAULT_WIZARD } from '../lib/studio/wizard'
import BinSidebar from '../components/Studio/BinSidebar'
import FilterBar from '../components/Studio/FilterBar'
import SourceToolbar from '../components/Studio/SourceToolbar'
import StagingView from '../components/Studio/StagingView'
import TrackTable from '../components/Studio/TrackTable'
import WizardModal from '../components/Studio/WizardModal'
import type { CustomBinRule, Track } from '../lib/types'
import { tracksToCsv } from '../lib/studio/exportCsv'
import { orderStaged, STAGING_ORDERS } from '../lib/studio/staging'
import { downloadFile } from '../lib/studio/download'

const PlotView = lazy(() => import('../components/PlotView'))
const CompareView = lazy(() => import('../components/CompareView/CompareView'))
const DuplicatesView = lazy(() => import('../components/DuplicatesView/DuplicatesView'))
const StatsView = lazy(() => import('../components/StatsView/StatsView'))
const ShareCardModal = lazy(() => import('../components/ShareCard/ShareCard'))
const WhatsNewModal = lazy(() => import('../components/WhatsNew/WhatsNew'))
const SyncHistoryModal = lazy(() => import('../components/SyncHistory/SyncHistory'))
const PlaylistEditorModal = lazy(() => import('../components/PlaylistEditor/PlaylistEditor'))
const TagEditorModal = lazy(() => import('../components/TagEditor/TagEditor'))
const PlaylistTargetModal = lazy(() => import('../components/PlaylistTarget/PlaylistTarget'))

type Tab = 'tracks' | 'plots' | 'staging' | 'compare' | 'stats' | 'duplicates'
type PlaylistTargetState =
  | { mode: 'add'; tracks: Track[] }
  | { mode: 'link' | 'update'; viewId: string; tracks: Track[] }

const VALID_TABS: Tab[] = ['tracks', 'plots', 'staging', 'compare', 'stats', 'duplicates']
const VALID_CATEGORIES: OYMCategory[] = ['genres', 'families', 'artists', 'years', 'tempo', 'moods', 'styles', 'decades', 'added', 'popularity', 'duration', 'sources', 'custom', 'tags']
const VALID_SORT_KEYS: readonly string[] = SORT_KEYS

export default function Studio() {
  const t = useT()
  const { lang } = useLang()
  const [searchParams] = useSearchParams()
  // Demo mode (?demo=1): browse a bundled fictional collection, no login,
  // no IndexedDB writes. Saving/exporting still asks to connect first.
  const isDemo = searchParams.get('demo') === '1'
  // Refresh-proof studio: restore last session (selection, filters, sorts)
  const [persisted] = useState(() => loadStudioState(isDemo))
  const [token, setToken] = useState(getAccessToken())
  const [cachedTracks, setTracks] = useState<Track[]>([])
  // Imported BPM / key values are laid over the estimates for everything below
  const [measured, setMeasured] = useState<MeasuredMap>(() => loadMeasured(isDemo, isDemo ? DEMO_MEASURED : {}))
  const tracks = useMemo(() => applyMeasured(cachedTracks, measured), [cachedTracks, measured])
  const measuredInputRef = useRef<HTMLInputElement | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const dismissNotice = useCallback(() => setNotice(null), [])
  const [binsOpen, setBinsOpen] = useState(false)
  const [hiddenColumns, toggleColumn] = useHiddenColumns()
  const [tab, setTab] = useState<Tab>(() => {
    // Share links (?tab=…) win over the restored session.
    const fromUrl = searchParams.get('tab')
    if (fromUrl && (VALID_TABS as string[]).includes(fromUrl)) return fromUrl as Tab
    if (persisted?.tab && (VALID_TABS as string[]).includes(persisted.tab)) return persisted.tab as Tab
    return 'tracks'
  })

  // OYM Category & Active Bin
  const [activeCategory, setActiveCategory] = useState<OYMCategory>(() => {
    const fromUrl = searchParams.get('cat')
    if (fromUrl && (VALID_CATEGORIES as string[]).includes(fromUrl)) return fromUrl as OYMCategory
    if (persisted?.activeCategory && (VALID_CATEGORIES as string[]).includes(persisted.activeCategory)) {
      return persisted.activeCategory as OYMCategory
    }
    return 'genres'
  })
  const [activeBinId, setActiveBinId] = useState<string>(
    () => searchParams.get('bin') || persisted?.activeBinId || 'all'
  )

  const [advanced, setAdvanced] = useState<AdvancedFilters>(() => persisted?.advanced ?? EMPTY_FILTERS)

  // User-defined bins (genre-keyword rules, persisted locally)
  const [customBins, setCustomBins] = useState<CustomBinRule[]>(() => loadCustomBins())

  // Manual tags (stored per track id, independent of syncs)
  const [tags, setTags] = useState<TagMap>(() => loadTags(isDemo, isDemo ? DEMO_TAGS : {}))
  const [tagEditorOpen, setTagEditorOpen] = useState(false)
  const updateTags = (next: TagMap) => {
    setTags(next)
    if (!saveTags(isDemo, next)) setNotice({ message: t('tagsNotSaved'), type: 'error' })
  }
  const removeTagEverywhere = (name: string) => {
    if (window.confirm(`${t('deleteTagConfirm')} "${name}"`)) updateTags(deleteTag(tags, name))
  }

  const updateMeasured = (next: MeasuredMap) => {
    setMeasured(next)
    return saveMeasured(isDemo, next)
  }
  const importMeasuredFile = (file: File | undefined) => {
    if (!file) return
    void file
      .arrayBuffer()
      .then((buffer) => {
        const result = importMeasured(decodeText(buffer), tracks)
        if (!updateMeasured({ ...measured, ...result.values })) throw new Error(t('measuredNotSaved'))
        setNotice({ message: `${t('measuredDone')}: ${result.matched} / ${result.rows}`, type: result.matched ? 'success' : 'info' })
      })
      .catch((error: unknown) => setNotice({ message: error instanceof Error ? error.message : String(error), type: 'error' }))
  }

  // Saved views (named filter snapshots)
  const [savedViews, setSavedViews] = useState<SavedView[]>(() => loadSavedViews())

  const snapshotView = () => ({
    search,
    sliders: { ...sliders },
    activeCategory,
    activeBinId,
    sorts: sorts.map((s) => ({ key: s.key, direction: s.direction })),
    advanced,
  })
  const saveCurrentView = (name: string) => {
    const view = createSavedView(name, snapshotView())
    if (!view || savedViews.length >= MAX_SAVED_VIEWS) return false
    setSavedViews((current) => [...current, view])
    return true
  }
  const applySavedView = (id: string) => {
    const view = savedViews.find((v) => v.id === id)
    if (!view) return
    setSearch(view.search)
    setAdvanced(sanitizeFilters(view.advanced))
    setSliders((current) => ({
      ...current,
      ...Object.fromEntries(
        Object.entries(view.sliders).filter(([key, value]) => key in DEFAULT_SLIDERS && typeof value === 'number')
      ),
    }))
    if ((VALID_CATEGORIES as string[]).includes(view.activeCategory)) {
      setActiveCategory(view.activeCategory as OYMCategory)
    }
    setActiveBinId(view.activeBinId)
    const validSorts = view.sorts.filter((item): item is { key: SortKey; direction: 1 | -1 } =>
      VALID_SORT_KEYS.includes(item.key)
    )
    if (validSorts.length) setSorts(validSorts)
  }
  const deleteSavedView = (id: string) => {
    setSavedViews((current) => current.filter((v) => v.id !== id))
  }

  // Advanced Filters & Sliders
  const [search, setSearch] = useState(() => searchParams.get('q') || persisted?.search || '')
  const [showSliders, setShowSliders] = useState(false)
  const [sliders, setSliders] = useState(() => ({ ...DEFAULT_SLIDERS, ...persisted?.sliders }))

  // Selection & Staging
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set(persisted?.selectedIds ?? []))
  const [sorts, setSorts] = useState<Sort[]>(() => {
    const valid = (persisted?.sorts ?? []).filter(
      (s): s is { key: SortKey; direction: 1 | -1 } => VALID_SORT_KEYS.includes(s.key)
    )
    return valid.length ? valid : [{ key: 'addedAt', direction: -1 }]
  })
  const [playlistName, setPlaylistName] = useState(persisted?.playlistName ?? 'My Cartridge Playlist')
  const [playlistDescription, setPlaylistDescription] = useState(
    persisted?.playlistDescription ?? 'Curated with Cartridge — Organize Your Music'
  )
  const [stagingSortOrder, setStagingSortOrder] = useState<string>(
    persisted?.stagingSortOrder && STAGING_ORDERS.includes(persisted.stagingSortOrder)
      ? persisted.stagingSortOrder
      : 'natural'
  )
  const [stagingOrder, setStagingOrder] = useState<string[] | null>(persisted?.stagingOrder ?? null)
  const [isSavingPlaylist, setIsSavingPlaylist] = useState(false)
  const playback = usePlayback(token)
  const library = useLibrarySync({ token, isDemo, trackCount: tracks.length, setTracks, setNotice })
  const { lastSync, spotifyLiveCount, syncProgress, sourceKind, sourceLabel, setSourceLabel } = library

  // Auto-Playlist Wizard Modal state
  const [wizardOpen, setWizardOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [whatsNewOpen, setWhatsNewOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [playlistTarget, setPlaylistTarget] = useState<PlaylistTargetState | null>(null)
  const [playlistEditorOpen, setPlaylistEditorOpen] = useState(false)
  const [wizardConfig, setWizardConfig] = useState(DEFAULT_WIZARD)

  const downloadBackup = () => {
    void exportBackup()
      .then((json) => {
        downloadFile(`cartridge-backup-${new Date().toISOString().slice(0, 10)}.json`, json, 'application/json;charset=utf-8')
        setNotice({ message: t('backupDone'), type: 'success' })
      })
      .catch(() => setNotice({ message: t('restoreFailed'), type: 'error' }))
  }

  const restoreBackupFile = (file: File | undefined) => {
    if (!file) return
    void file
      .text()
      .then((raw) => importBackup(raw))
      .then((count) =>
        loadStoredTracks().then(() => {
          setTags(loadTags(false))
          setMeasured(loadMeasured(false))
          return count
        })
      )
      .then((count) =>
        database.tracks.toArray().then((all) => {
          saveSnapshot(Object.fromEntries(all.map((tr) => [tr.id, `${tr.name} — ${tr.artist}`])))
          return count
        })
      )
      .then((count) =>
        setNotice({ message: `${t('restoreDone')}: ${count.toLocaleString()} tracks`, type: 'success' })
      )
      .catch(() => setNotice({ message: t('restoreFailed'), type: 'error' }))
  }
  // Load tracks and ensure all have 100% audio features
  const loadStoredTracks = async () => {
    const loaded = await database.tracks.toArray()
    let hasMissing = false
    const enriched = loaded.map((t) => {
      if (!t.audioFeatures) {
        hasMissing = true
        return {
          ...t,
          audioEstimated: true,
          audioFeatures: estimateAudioFeatures(
            { id: t.id, name: t.name, duration_ms: t.durationMs, popularity: t.popularity, release_date: t.releaseDate || undefined },
            t.artistGenres
          ),
        }
      }
      return t
    })

    if (hasMissing && enriched.length > 0) {
      await database.tracks.bulkPut(enriched)
    }
    setTracks(enriched)
  }

  useEffect(() => {
    if (isDemo) {
      setTracks(buildDemoTracks())
      setSourceLabel(t('demoCollection'))
      setNotice({ message: t('demoNotice'), type: 'info' })
    } else {
      loadStoredTracks()
      library.restoreSource()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDemo])

  // Revive an expired access token with the stored refresh token
  useEffect(() => {
    if (getAccessToken()) return
    let cancelled = false
    getValidAccessToken()
      .then((fresh) => {
        if (!cancelled && fresh) setToken(fresh)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  // Fresh-connect flag set by the /callback page
  useEffect(() => {
    let flag = false
    try {
      flag =
        sessionStorage.getItem('cartridge.justConnected') === '1' ||
        sessionStorage.getItem('crates.justConnected') === '1'
      sessionStorage.removeItem('cartridge.justConnected')
      sessionStorage.removeItem('crates.justConnected')
    } catch {
      // ignore
    }
    if (flag && getAccessToken()) {
      setToken(getAccessToken())
      setNotice({
        message: 'Spotify connected successfully! Press Sync to fetch all your tracks.',
        type: 'success',
      })
    }
  }, [])

  // Escape closes any open modal; "/" focuses search (when not typing)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setWizardOpen(false)
        setShareOpen(false)
        setWhatsNewOpen(false)
        setHistoryOpen(false)
        setPlaylistTarget(null)
        setTagEditorOpen(false)
        return
      }
      if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const target = event.target as HTMLElement | null
        const tag = target?.tagName
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return
        event.preventDefault()
        document.getElementById('studio-search')?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Persist studio session (debounced) — refresh-proof staging & filters
  useEffect(() => {
    const id = window.setTimeout(() => {
      saveStudioState(isDemo, {
        selectedIds: [...selectedIds].slice(0, MAX_PERSISTED_IDS),
        stagingSortOrder,
        stagingOrder,
        playlistName,
        playlistDescription,
        tab,
        search,
        sliders,
        activeCategory,
        activeBinId,
        sorts,
        advanced,
      })
    }, 500)
    return () => window.clearTimeout(id)
  }, [isDemo, selectedIds, stagingSortOrder, stagingOrder, playlistName, playlistDescription, tab, search, sliders, activeCategory, activeBinId, sorts, advanced])

  // Shareable views: mirror tab/category/bin/search into the URL (debounced)
  useEffect(() => {
    const id = window.setTimeout(() => {
      const next = buildViewSearch(window.location.search, {
        tab,
        cat: activeCategory,
        bin: activeBinId,
        q: search,
      })
      if (next !== window.location.search) {
        window.history.replaceState({}, '', `${window.location.pathname}${next}`)
      }
    }, 400)
    return () => window.clearTimeout(id)
  }, [tab, activeCategory, activeBinId, search])

  // Compute all OYM Bins (Genres, Moods, Styles, Decades, Added, Popularity, Duration, Sources, Custom)
  const allOYMBins = useMemo(() => {
    return computeAllOYMBins(tracks, tracks.length ? sourceLabel : undefined, customBins, tags)
  }, [tracks, sourceLabel, customBins, tags])

  const binIndex = useMemo(() => indexBins(allOYMBins), [allOYMBins])
  const binName = (bin: OYMBin) => {
    if (bin.id === UNPLAYLISTED_BIN_ID) return t('unplaylistedBin')
    return bin.category === 'genres' ? genreLabel(bin.label, lang) : bin.label
  }

  // Persist custom bin rules locally
  useEffect(() => {
    saveCustomBins(customBins)
  }, [customBins])

  // Persist saved views locally
  useEffect(() => {
    saveSavedViews(savedViews)
  }, [savedViews])

  // Drop stale bin ids (shared links / restored sessions pointing at bins
  // that no longer exist) back to the full library.
  useEffect(() => {
    if (activeBinId !== 'all' && tracks.length > 0) {
      const exists = (Object.keys(allOYMBins) as OYMCategory[]).some((cat) =>
        allOYMBins[cat].some((b) => b.id === activeBinId)
      )
      if (!exists) setActiveBinId('all')
    }
  }, [tracks.length, activeBinId, allOYMBins])

  // Without any genre data the Genres category is just one giant bin: hide it
  const genresMissing = useMemo(() => tracks.length > 0 && !tracks.some((tr) => tr.artistGenres.length), [tracks])
  useEffect(() => {
    if (!genresMissing || activeCategory !== 'genres') return
    setActiveCategory('artists')
    setActiveBinId('all')
  }, [genresMissing, activeCategory])

  // Find active bin object across all categories
  const activeBinObject = useMemo<OYMBin | null>(() => {
    if (activeBinId === 'all') return null
    for (const cat of Object.keys(allOYMBins) as OYMCategory[]) {
      const found = allOYMBins[cat].find((b) => b.id === activeBinId)
      if (found) return found
    }
    return null
  }, [allOYMBins, activeBinId])

  // Get track IDs from active bin
  const activeBinTrackIds = useMemo(() => {
    if (!activeBinObject) return null
    return new Set(activeBinObject.trackIds)
  }, [activeBinObject])

  // Reset all filters
  const resetFilters = () => {
    setSearch('')
    setSliders(DEFAULT_SLIDERS)
    setAdvanced(EMPTY_FILTERS)
  }

  const isFiltersApplied =
    Boolean(search) ||
    (Object.keys(DEFAULT_SLIDERS) as (keyof typeof DEFAULT_SLIDERS)[]).some((key) =>
      key.startsWith('min') ? sliders[key] > DEFAULT_SLIDERS[key] : sliders[key] < DEFAULT_SLIDERS[key]
    ) ||
    activeFilterCount(advanced) > 0

  // Filtered tracks based on bin, multi-filters, and search
  const filteredTracks = useMemo(
    () =>
      queryTracks(
        tracks,
        {
          search,
          sliders,
          advanced,
          binTrackIds: activeBinTrackIds,
          sorts,
        },
        binIndex
      ),
    [tracks, activeBinTrackIds, search, sliders, sorts, advanced, binIndex]
  )

  const hasPopularity = useMemo(() => tracks.some((tr) => tr.popularity >= 0), [tracks])
  const hasEstimates = useMemo(() => tracks.some((tr) => tr.audioEstimated), [tracks])

  // Selected tracks for staging with optional order (incl. DJ flow order)
  const stagedTracks = useMemo(
    () => orderStaged(tracks.filter((t) => selectedIds.has(t.id)), stagingSortOrder, stagingOrder),
    [tracks, selectedIds, stagingSortOrder, stagingOrder]
  )

  const optimizeStagingFlow = () => {
    if (stagedTracks.length < 3) return
    setStagingOrder(optimizeFlow(stagedTracks).map((t) => t.id))
    setStagingSortOrder('natural')
  }

  const moveStaged = (from: number, to: number) => {
    if (from === to) return
    const ids = stagedTracks.map((t) => t.id)
    const [moved] = ids.splice(from, 1)
    if (!moved) return
    ids.splice(to, 0, moved)
    setStagingOrder(ids)
    setStagingSortOrder('natural')
  }

  const demoEditor = useMemo(() => (isDemo ? demoBackend(buildDemoTracks()) : undefined), [isDemo])

  // The demo holds made-up songs: nothing from it may be written to a real account
  const refuseDemoWrite = () => {
    if (isDemo) setNotice({ message: t('demoNoWrite'), type: 'info' })
    return isDemo
  }

  // Generic Spotify Playlist Creator & Exporter
  const createAndExportPlaylist = async (title: string, trackList: Track[], desc: string) => {
    if (refuseDemoWrite()) return
    if (!token) {
      setNotice({
        message: 'Connect Spotify before creating a playlist.',
        type: 'info',
        action: { label: 'Connect Spotify', onClick: () => loginWithSpotify(true) },
      })
      return
    }
    if (!trackList.length) {
      setNotice({ message: 'No tracks to add to the playlist.', type: 'info' })
      return
    }

    setIsSavingPlaylist(true)
    try {
      setNotice({ message: `Creating and exporting "${title}" with ${trackList.length} tracks to Spotify...`, type: 'info' })
      const playlist = await createPlaylist(
        title,
        trackList.map((t) => t.id),
        desc
      )
      setIsSavingPlaylist(false)
      setNotice({
        message: `Successfully created playlist "${title}" with ${trackList.length} tracks!`,
        url: playlist.external_urls.spotify,
        type: 'success',
      })
    } catch (error) {
      setIsSavingPlaylist(false)
      const errStr = error instanceof Error ? error.message : 'Failed to export playlist to Spotify.'
      setNotice({
        message: errStr,
        type: 'error',
        action: {
          label: 'Grant Spotify Permissions',
          onClick: () => loginWithSpotify(true),
        },
      })
    }
  }

  // Appending to existing playlists, and smart playlists (a saved view linked to one)
  const openPlaylistTarget = (next: PlaylistTargetState) => {
    if (refuseDemoWrite()) return
    if (!token) {
      setNotice({
        message: t('connectFirst'),
        type: 'info',
        action: { label: t('connectSpotify'), onClick: () => loginWithSpotify(true) },
      })
      return
    }
    if (!next.tracks.length && next.mode === 'add') return
    setPlaylistTarget(next)
  }

  const openSmartPlaylist = (view: SavedView) => {
    if (syncProgress) return
    if (view.link && view.link.source !== sourceKey(lastSync)) {
      setNotice({ message: `${t('wrongSource')} ${view.link.source.replace(/^[a-z]+:/, '')}`, type: 'info' })
      return
    }
    const result = resolveView(tracks, view, binIndex)
    if (!result.ok) {
      setNotice({ message: t('viewBinsMissing'), type: 'error' })
      return
    }
    openPlaylistTarget({ mode: view.link ? 'update' : 'link', viewId: view.id, tracks: result.tracks })
  }

  const targetView =
    playlistTarget && playlistTarget.mode !== 'add' ? savedViews.find((v) => v.id === playlistTarget.viewId) : undefined

  const setViewLink = (id: string, link: SavedView['link']) =>
    setSavedViews((current) => current.map((v) => (v.id === id ? { ...v, link } : v)))

  // Save Bin Directly as Spotify Playlist
  const saveBinAsPlaylist = async (bin: OYMBin) => {
    const ids = new Set(bin.trackIds)
    const binTracks = tracks.filter((t) => ids.has(t.id))
    await createAndExportPlaylist(
      `${bin.label} (Cartridge)`,
      binTracks,
      `Curated by Cartridge (${bin.categoryLabel}: ${bin.label}) with ${binTracks.length} tracks.`
    )
  }

  // Save Current Filtered View as Playlist
  const saveFilteredAsPlaylist = async () => {
    const title = activeBinObject ? `${activeBinObject.label} (Filtered)` : 'Cartridge Selection'
    await createAndExportPlaylist(
      title,
      filteredTracks,
      `Curated selection of ${filteredTracks.length} tracks using Cartridge — Organize Your Music.`
    )
  }

  // Export the full filtered view as CSV (backup / spreadsheets)
  const exportFilteredCsv = () => {
    if (filteredTracks.length) downloadFile('cartridge-export.csv', tracksToCsv(filteredTracks, tags), 'text/csv;charset=utf-8')
  }

  // Active bin title details
  const activeBinTitle = activeBinObject
    ? `${binName(activeBinObject)} (${activeBinObject.trackCount} tracks / ${activeBinObject.artistCount} artists)`
    : `All Tracks (${tracks.length.toLocaleString()} tracks / ${new Set(tracks.map((t) => t.artist)).size} artists)`

  return (
    <main className="app-frame">
      {/* App Header */}
      <header className="app-header">
        <Link className="brand" to="/">
          <img src="/logo.svg" alt="Cartridge" className="brand-logo" width={32} height={32} />
          <span className="brand-name">Cartridge</span>
          <span className="brand-sub">{t('organizeYourMusic')}</span>
        </Link>

        <div className="header-actions">
          <LangToggle />
          {token ? (
            <>
              <span className="connected">
                <span /> {t('connected')}
              </span>
              <button
                className="icon-button"
                title={t('disconnect')}
                onClick={() => {
                  logout()
                  clearStudioState(false)
                  playback.stop()
                  setToken(null)
                  library.reset()
                  // Privacy: disconnecting also wipes the on-device track
                  // cache so nothing personal stays behind on shared machines.
                  setTracks([])
                  setSelectedIds(new Set())
                  setStagingOrder(null)
                  setNotice({ message: 'Disconnected. Local track cache cleared.', type: 'info' })
                  clearSnapshot()
                  void clearLibrary().catch(() => {})
                }}
              >
                <LogOut size={15} />
              </button>
            </>
          ) : (
            <button className="button button-dark" onClick={() => loginWithSpotify(true)}>
              <Headphones size={15} /> {t('connectSpotify')}
            </button>
          )}
        </div>
      </header>

      <SourceToolbar
        library={library}
        trackCount={tracks.length}
        token={token}
        isDemo={isDemo}
        onBackup={downloadBackup}
        onRestoreFile={restoreBackupFile}
        onWhatsNew={() => setWhatsNewOpen(true)}
        onHistory={() => setHistoryOpen(true)}
      />

      {playback.notAllowed && !isDemo && (
        <div className="access-notice" role="alert">
          <strong>{t('notAllowedTitle')}</strong>
          <p>{t('notAllowedBody')}</p>
          <a className="button button-accent" href="/app?demo=1">{t('tryDemo')}</a>
        </div>
      )}

      {/* OYM intro + collection summary (playlistmachinery parity) */}
      {!tracks.length && !syncProgress && (
        <div className="oym-intro">
          <h2>Get your music collection in order</h2>
          <p>Saved tracks or your playlists — binned by artist, year, date added, duration and more. Playlists only change when you save or confirm.</p>
          <ol>
            <li><strong>Select</strong> what music you&apos;d like to organize above (Liked Songs or a specific playlist).</li>
            <li><strong>Click</strong> on Organize your music. If this is your first visit, you will be asked to login.</li>
            <li><strong>Login</strong> with Spotify — Cartridge places all tracks into bins: Artists, Years, Decades, Added, Duration and more.</li>
            <li><strong>Pick</strong> a bin. View properties, plot tracks, preview songs.</li>
            <li><strong>Select</strong> tracks → they land in your <strong>Staging Playlist</strong>.</li>
            <li><strong>Save</strong> the staging playlist to Spotify. Or append it to a playlist you own, or tidy one up with Edit a playlist.</li>
          </ol>
        </div>
      )}
      {notice && <Toast notice={notice} onClose={dismissNotice} />}

      {/* Organize Your Music Workspace */}
      <div className="organizer">
        <button className="button button-light sidebar-toggle" onClick={() => setBinsOpen((v) => !v)} aria-expanded={binsOpen}>
          <Layers size={14} /> {t('showBins')}{activeBinObject ? `: ${binName(activeBinObject)}` : ''}
        </button>
        <BinSidebar
          bins={allOYMBins}
          binName={binName}
          trackCount={tracks.length}
          genresMissing={genresMissing}
          activeCategory={activeCategory}
          setActiveCategory={setActiveCategory}
          activeBinId={activeBinId}
          setActiveBinId={setActiveBinId}
          open={binsOpen}
          setOpen={setBinsOpen}
          advanced={advanced}
          setAdvanced={setAdvanced}
          tags={tags}
          onDeleteTag={removeTagEverywhere}
          customBins={customBins}
          setCustomBins={setCustomBins}
          onSaveBin={saveBinAsPlaylist}
        />

        {/* Main Content Area */}
        <section className="main-panel">
          {/* Panel Top Heading & Actions */}
          <div className="panel-top">
            <div className="panel-info">
              <p className="kicker">
                {activeBinObject ? activeBinObject.categoryLabel.toUpperCase() : 'YOUR MUSIC'} · ORGANIZED
              </p>
              <h1>{activeBinTitle}</h1>
              <p className="subhead">
                {filteredTracks.length.toLocaleString()} tracks showing · {new Set(filteredTracks.map((t) => t.artist)).size} artists
              </p>
            </div>

            <div className="panel-actions">
              <button className="wizard-trigger-btn" onClick={() => setWizardOpen(true)}>
                <Wand2 size={15} /> {t('autoWizard')}
              </button>

              {activeBinObject ? (
                <button
                  className="button button-accent"
                  onClick={() => saveBinAsPlaylist(activeBinObject)}
                  disabled={!filteredTracks.length || isSavingPlaylist}
                >
                  <Music2 size={14} /> {isSavingPlaylist ? t('saving') : `Save "${activeBinObject.label}" ${t('saveAsPlaylist')}`}
                </button>
              ) : (
                <button
                  className="button button-dark"
                  onClick={saveFilteredAsPlaylist}
                  disabled={!filteredTracks.length || isSavingPlaylist}
                >
                  <Music2 size={14} /> {isSavingPlaylist ? t('saving') : `${t('saveView')} (${filteredTracks.length})`}
                </button>
              )}

              <Menu label={t('more')}>
                <button onClick={() => setSelectedIds(new Set(filteredTracks.map((t) => t.id)))}>
                  <Check size={14} /> {t('selectAll')} ({filteredTracks.length})
                </button>
                <button onClick={() => openPlaylistTarget({ mode: 'add', tracks: filteredTracks })} disabled={!filteredTracks.length}>
                  <ListPlus size={14} /> {t('addToExisting')} ({filteredTracks.length})
                </button>
                <button
                  onClick={() => {
                    if (token || isDemo) setPlaylistEditorOpen(true)
                    else setNotice({ message: t('connectFirst'), type: 'info', action: { label: t('connectSpotify'), onClick: () => loginWithSpotify(true) } })
                  }}
                >
                  <ListMusic size={14} /> {t('editPlaylist')}
                </button>
                <button onClick={() => setTagEditorOpen(true)} disabled={!stagedTracks.length}>
                  <Tag size={14} /> {t('tagSelected')} ({stagedTracks.length})
                </button>
                <button onClick={() => measuredInputRef.current?.click()} disabled={!tracks.length}>
                  <FileUp size={14} /> {t('importMeasured')}
                </button>
                {Object.keys(measured).length > 0 && (
                  <button onClick={() => window.confirm(t('clearMeasuredConfirm')) && updateMeasured({})}>
                    <X size={14} /> {t('clearMeasured')} ({Object.keys(measured).length})
                  </button>
                )}
                <button onClick={exportFilteredCsv} disabled={!filteredTracks.length}>
                  <Download size={14} /> {t('exportCsv')} ({filteredTracks.length})
                </button>
                <button
                  disabled={!filteredTracks.length}
                  onClick={() => {
                    void copyText(filteredTracks.map((tr) => tr.uri).join('\n')).then((ok) =>
                      setNotice({ message: ok ? t('copiedUris') : t('restoreFailed'), type: ok ? 'success' : 'error' })
                    )
                  }}
                >
                  <Share2 size={14} /> {t('copyUris')} ({filteredTracks.length})
                </button>
                <button onClick={() => setShareOpen(true)} disabled={!tracks.length}>
                  <Share2 size={14} /> {t('share')}
                </button>
              </Menu>
            </div>
          </div>

          {/* Navigation Tabs */}
          <nav className="tabs">
            <button className={`tab ${tab === 'tracks' ? 'active' : ''}`} onClick={() => setTab('tracks')}>
              {t('tabTracks')}
            </button>
            <button className={`tab ${tab === 'plots' ? 'active' : ''}`} onClick={() => setTab('plots')}>
              {t('tabPlots')}
            </button>
            <button className={`tab ${tab === 'stats' ? 'active' : ''}`} onClick={() => setTab('stats')}>
              {t('tabStats')}
            </button>
            <button className={`tab ${tab === 'staging' ? 'active' : ''}`} onClick={() => setTab('staging')}>
              {t('tabStaging')} ({stagedTracks.length})
            </button>
            <button className={`tab ${tab === 'compare' ? 'active' : ''}`} onClick={() => setTab('compare')}>
              {t('tabCompare')}
            </button>
            <button className={`tab ${tab === 'duplicates' ? 'active' : ''}`} onClick={() => setTab('duplicates')}>
              {t('tabDuplicates')}
            </button>
          </nav>

          <BinChips filters={advanced} bins={binIndex} onChange={setAdvanced} />

          {/* TAB: TRACKS VIEW */}
          {tab === 'tracks' && (
            <>
              <FilterBar
                search={search}
                setSearch={setSearch}
                showSliders={showSliders}
                setShowSliders={setShowSliders}
                sliders={sliders}
                setSliders={setSliders}
                advanced={advanced}
                setAdvanced={setAdvanced}
                hiddenColumns={hiddenColumns}
                onToggleColumn={toggleColumn}
                hasPopularity={hasPopularity}
                hasEstimates={hasEstimates}
                hasMeasured={Object.keys(measured).length > 0}
                filtersApplied={isFiltersApplied}
                onReset={resetFilters}
                savedViews={savedViews}
                onSaveView={saveCurrentView}
                onApplyView={applySavedView}
                onDeleteView={deleteSavedView}
                onSmartPlaylist={openSmartPlaylist}
                smartDisabled={!tracks.length || syncProgress !== null}
                tracks={filteredTracks}
              />
              <TrackTable
                tracks={filteredTracks}
                selectedIds={selectedIds}
                setSelectedIds={setSelectedIds}
                sorts={sorts}
                setSorts={setSorts}
                tags={tags}
                hiddenColumns={hiddenColumns}
                hasPopularity={hasPopularity}
                playback={playback}
              />
            </>
          )}

          {/* TAB: AUDIO PROFILE SCATTER PLOTS (lazy: recharts loads on demand) */}
          {tab === 'plots' && (
            <Suspense fallback={<div className="empty"><strong>Loading plots…</strong></div>}>
              <PlotView
                tracks={filteredTracks}
                onSelect={(id) => setSelectedIds((current) => new Set([...current, id]))}
                onSelectMany={(ids) => setSelectedIds((current) => new Set([...current, ...ids]))}
              />
            </Suspense>
          )}

          {/* TAB: LIBRARY STATS (lazy: recharts loads on demand) */}
          {tab === 'stats' && (
            <Suspense fallback={<div className="empty"><strong>Loading stats…</strong></div>}>
              <StatsView tracks={tracks} />
            </Suspense>
          )}

          {/* TAB: COMPARE BINS */}
          {tab === 'compare' && (
            <Suspense fallback={<div className="empty"><strong>Loading compare…</strong></div>}>
              <CompareView
                bins={allOYMBins}
                tracks={tracks}
                onStage={(ids) => {
                  setSelectedIds((current) => new Set([...current, ...ids]))
                  setTab('staging')
                }}
              />
            </Suspense>
          )}

          {/* TAB: FIND DUPLICATES */}
          {tab === 'duplicates' && (
            <Suspense fallback={<div className="empty"><strong>Loading duplicates…</strong></div>}>
              <DuplicatesView
                tracks={tracks}
                onStage={(ids) => {
                  setSelectedIds((current) => new Set([...current, ...ids]))
                  setTab('staging')
                }}
              />
            </Suspense>
          )}

          {/* TAB: STAGING PLAYLIST VIEW */}
          {tab === 'staging' && (
            <StagingView
              tracks={stagedTracks}
              name={playlistName}
              description={playlistDescription}
              setName={setPlaylistName}
              setDescription={setPlaylistDescription}
              sortOrder={stagingSortOrder}
              setSortOrder={(order) => {
                setStagingSortOrder(order)
                setStagingOrder(null)
              }}
              onOptimize={optimizeStagingFlow}
              flowOptimized={stagingOrder !== null}
              onMove={moveStaged}
              onSave={() => createAndExportPlaylist(playlistName, stagedTracks, playlistDescription)}
              onAddToExisting={() => openPlaylistTarget({ mode: 'add', tracks: stagedTracks })}
              onTag={() => setTagEditorOpen(true)}
              onClear={() => {
                setSelectedIds(new Set())
                setStagingOrder(null)
              }}
              onRemove={(id) =>
                setSelectedIds((current) => {
                  const next = new Set(current)
                  next.delete(id)
                  return next
                })
              }
              isSaving={isSavingPlaylist}
            />
          )}
        </section>
      </div>

      {/* Share Taste Modal */}
      {shareOpen && (
        <Suspense fallback={null}>
          <ShareCardModal
            tracks={tracks}
            sourceLabel={sourceLabel}
            liveCount={spotifyLiveCount}
            onClose={() => setShareOpen(false)}
          />
        </Suspense>
      )}

      {/* WhatsNew Modal — new Liked Songs since the last sync */}
      {whatsNewOpen && lastSync && (
        <Suspense fallback={null}>
          <WhatsNewModal
            sinceIso={new Date(lastSync.at).toISOString()}
            currentIds={tracks.map((tr) => tr.id)}
            onSync={() => {
              setWhatsNewOpen(false)
              library.sync()
            }}
            onClose={() => setWhatsNewOpen(false)}
          />
        </Suspense>
      )}

      {/* Sync history Modal */}
      {historyOpen && (
        <Suspense fallback={null}>
          <SyncHistoryModal onClose={() => setHistoryOpen(false)} />
        </Suspense>
      )}

      <input
        ref={measuredInputRef}
        type="file"
        accept=".csv,.tsv,.txt,text/csv,text/plain"
        data-testid="measured-file"
        hidden
        onChange={(e) => {
          importMeasuredFile(e.target.files?.[0])
          e.target.value = ''
        }}
      />

      {playlistEditorOpen && (token || isDemo) && (
        <Suspense fallback={null}>
          <PlaylistEditorModal
            tracks={tracks}
            backend={demoEditor}
            note={isDemo ? t('demoEditorNote') : undefined}
            onClose={() => setPlaylistEditorOpen(false)}
          />
        </Suspense>
      )}

      {tagEditorOpen && stagedTracks.length > 0 && (
        <Suspense fallback={null}>
          <TagEditorModal
            trackIds={stagedTracks.map((tr) => tr.id)}
            tags={tags}
            onChange={updateTags}
            onClose={() => setTagEditorOpen(false)}
          />
        </Suspense>
      )}

      {/* Append to a playlist / link or update a smart playlist */}
      {playlistTarget && (playlistTarget.mode === 'add' || targetView) && (
        <Suspense fallback={null}>
          <PlaylistTargetModal
            heading={
              playlistTarget.mode === 'add'
                ? t('addToExisting')
                : `${t(playlistTarget.mode === 'link' ? 'linkSmart' : 'updateSmart')}: ${targetView?.name}`
            }
            note={t(playlistTarget.mode === 'add' ? 'appendNote' : 'smartNote')}
            tracks={playlistTarget.tracks}
            linking={playlistTarget.mode !== 'add'}
            newPlaylistName={targetView?.name}
            target={targetView?.link ? { id: targetView.link.playlistId, name: targetView.link.playlistName } : undefined}
            onUnlink={
              targetView?.link
                ? () => {
                    setViewLink(targetView.id, undefined)
                    setPlaylistTarget(null)
                  }
                : undefined
            }
            onDone={(result) => {
              if (targetView) {
                setViewLink(targetView.id, {
                  playlistId: result.playlistId,
                  playlistName: result.playlistName,
                  source: sourceKey(lastSync),
                  updatedAt: Date.now(),
                })
              }
              setPlaylistTarget(null)
              setNotice({
                message: `${result.playlistName}: ${result.added} ${t('songsAdded')}`,
                url: result.url,
                type: 'success',
              })
            }}
            onClose={() => setPlaylistTarget(null)}
          />
        </Suspense>
      )}

      {/* Auto-Playlist Wizard Modal */}
      {wizardOpen && (
        <WizardModal
          tracks={tracks}
          config={wizardConfig}
          setConfig={setWizardConfig}
          sourceName={sourceKind === 'liked' ? t('likedSongsSrc') : sourceLabel}
          saving={isSavingPlaylist}
          onCreate={async (title, picked, description) => {
            await createAndExportPlaylist(title, picked, description)
            setWizardOpen(false)
          }}
          onClose={() => setWizardOpen(false)}
        />
      )}
    </main>
  )
}
