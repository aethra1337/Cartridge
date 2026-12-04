import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { BrowserRouter, Link, Route, Routes, useLocation, useSearchParams } from 'react-router-dom'
import Landing from './pages/Landing'
import Callback from './pages/Callback'
import NotFound from './pages/NotFound'
import {
  Check,
  Download,
  FileUp,
  Headphones,
  History,
  Layers,
  Link2,
  ListMusic,
  ListPlus,
  LogOut,
  Music2,
  Play,
  RefreshCw,
  Search,
  Share2,
  Sliders,
  Sparkles,
  Tag,
  Wand2,
  X,
} from 'lucide-react'
import './modern.css'
import './studio.css'
import { DualRange, Menu, Toast, type Notice } from './components/Studio/ui'
import { useMediaQuery, useVirtualRows } from './components/Studio/hooks'
import { getAccessToken, getValidAccessToken, loginWithSpotify, logout } from './lib/spotify/auth'
import { syncPlaylistTracks, syncSavedTracks, syncAllTracks, getLastSync, type SyncProgress } from './lib/cache/hydration'
import { clearLibrary, database, type SyncHistoryRecord } from './lib/cache/database'
import {
  createPlaylist,
  getAllUserPlaylists,
  getCurrentUser,
  getSavedTracksCount,
  parsePlaylistId,
  pauseDevicePlayback,
  playUrisOnDevice,
  SpotifyApiError,
  type SpotifyPlaylistItem,
} from './lib/spotify/api'
import { decidePlaybackMode, ensurePlayer, getPlayerDeviceId, pauseFullPlayback, teardownPlayer } from './lib/spotify/player'
import { computeAllOYMBins, UNPLAYLISTED_BIN_ID, type OYMBin, type OYMCategory } from './lib/oym/bins'
import { PLAYLIST_PRESETS, type PlaylistPreset } from './lib/oym/presets'
import { estimateAudioFeatures } from './lib/oym/audioIntelligence'
import { buildDemoTracks } from './lib/demo/tracks'
import { flowLabel, flowScore, optimizeFlow, transitionScores } from './lib/dj/flow'
import { LangToggle, useLang, useT } from './lib/i18n'
import { EMPTY_FILTERS, activeFilterCount, binKey, indexBins, sanitizeFilters, toggleBin, type AdvancedFilters } from './lib/oym/filters'
import { genreLabel } from './lib/oym/genres'
import { BinChips, RangeFilters } from './components/AdvancedFilters/AdvancedFilters'
import { loadStudioState, saveStudioState, clearStudioState, MAX_PERSISTED_IDS } from './lib/studio/persist'
import { buildViewSearch } from './lib/studio/viewParams'
import { createCustomBin, loadCustomBins, saveCustomBins, MAX_CUSTOM_BINS } from './lib/studio/customBins'
import { copyText } from './lib/studio/clipboard'
import { exportBackup, importBackup } from './lib/cache/backup'
import { createSavedView, loadSavedViews, saveSavedViews, sourceKey, MAX_SAVED_VIEWS, type SavedView } from './lib/studio/savedViews'
import { deleteTag, listTags, loadTags, saveTags, type TagMap } from './lib/studio/tags'
import { applyMeasured, camelot, decodeText, importMeasured, loadMeasured, saveMeasured, type MeasuredMap } from './lib/studio/measured'
import { DEMO_MEASURED, DEMO_TAGS, demoBackend } from './lib/demo/showcase'
import { queryTracks, resolveView, SORT_KEYS, type SortKey } from './lib/studio/applyView'
import { clearSnapshot, saveSnapshot } from './lib/studio/librarySnapshot'
import type { CustomBinRule, Track } from './lib/types'

const PlotView = lazy(() => import('./components/PlotView'))
const CompareView = lazy(() => import('./components/CompareView/CompareView'))
const DuplicatesView = lazy(() => import('./components/DuplicatesView/DuplicatesView'))
const StatsView = lazy(() => import('./components/StatsView/StatsView'))
const ShareCardModal = lazy(() => import('./components/ShareCard/ShareCard'))
const WhatsNewModal = lazy(() => import('./components/WhatsNew/WhatsNew'))
const SyncHistoryModal = lazy(() => import('./components/SyncHistory/SyncHistory'))
const PlaylistEditorModal = lazy(() => import('./components/PlaylistEditor/PlaylistEditor'))
const TagEditorModal = lazy(() => import('./components/TagEditor/TagEditor'))
const PlaylistTargetModal = lazy(() => import('./components/PlaylistTarget/PlaylistTarget'))

  type Tab = 'tracks' | 'plots' | 'staging' | 'compare' | 'stats' | 'duplicates'
type MusicSourceKind = 'liked' | 'playlist' | 'all'
type PlaylistTargetState =
  | { mode: 'add'; tracks: Track[] }
  | { mode: 'link' | 'update'; viewId: string; tracks: Track[] }

// OYM parity: cap rendered rows, always export the full selection
const ROW_HEIGHT = 40
const MAX_STAGING_ROWS = 400
const MOBILE_PAGE = 100
const COLUMNS_KEY = 'cartridge.columns.v1'
// Optional table columns with their 1-based position
const COLUMNS = [
  ['ARTIST', 5], ['TOP GENRE', 6], ['YEAR', 7], ['ADDED', 8], ['BPM', 9], ['NRGY', 10], ['DNC', 11],
  ['VAL', 12], ['ACOU', 13], ['SPCH', 14], ['LOUD', 15], ['LIVE', 16], ['POP', 17], ['DUR', 18],
] as const

const VALID_TABS: Tab[] = ['tracks', 'plots', 'staging', 'compare', 'stats', 'duplicates']
const VALID_CATEGORIES: OYMCategory[] = ['genres', 'families', 'artists', 'years', 'tempo', 'moods', 'styles', 'decades', 'added', 'popularity', 'duration', 'sources', 'custom', 'tags']
const VALID_SORT_KEYS: readonly string[] = SORT_KEYS
const VALID_STAGING_ORDERS = ['natural', 'bpm_asc', 'bpm_desc', 'energy_ramp', 'popularity', 'newest']

function fisherYates<T>(list: T[]): T[] {  const arr = [...list]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

function trackMatchesMood(track: Track, mood: string): boolean {
  if (mood === 'all') return true
  const energy = track.audioFeatures?.energy ?? 0.55
  const valence = track.audioFeatures?.valence ?? 0.5
  const dance = track.audioFeatures?.danceability ?? 0.55
  const tempo = track.audioFeatures?.tempo ?? 120
  switch (mood) {
    case 'amped':
      return energy >= 0.75 && valence >= 0.5
    case 'danceable':
      return dance >= 0.65
    case 'chill':
      return energy <= 0.45 && tempo <= 110
    case 'anger':
      return energy >= 0.7 && valence <= 0.35
    case 'sad':
      return energy <= 0.45 && valence <= 0.35
    case 'happy':
      return valence >= 0.65
    default:
      return true
  }
}

function Studio() {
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
  const [lastSync, setLastSync] = useState<SyncHistoryRecord | null>(null)
  const [spotifyLiveCount, setSpotifyLiveCount] = useState<number | null>(null)
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const dismissNotice = useCallback(() => setNotice(null), [])
  const [binsOpen, setBinsOpen] = useState(false)
  const [binSort, setBinSort] = useState<'count' | 'name'>('count')
  const [mobileLimit, setMobileLimit] = useState(MOBILE_PAGE)
  const isMobile = useMediaQuery('(max-width: 640px)')
  const [hiddenColumns, setHiddenColumns] = useState<string[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(COLUMNS_KEY) || '[]')
      return Array.isArray(raw) ? raw : []
    } catch {
      return []
    }
  })
  const toggleColumn = (name: string) => {
    const next = hiddenColumns.includes(name) ? hiddenColumns.filter((c) => c !== name) : [...hiddenColumns, name]
    setHiddenColumns(next)
    try {
      localStorage.setItem(COLUMNS_KEY, JSON.stringify(next))
    } catch {
      // per-viewer convenience only
    }
  }
  const [tab, setTab] = useState<Tab>(() => {
    // Share links (?tab=…) win over the restored session.
    const fromUrl = searchParams.get('tab')
    if (fromUrl && (VALID_TABS as string[]).includes(fromUrl)) return fromUrl as Tab
    if (persisted?.tab && (VALID_TABS as string[]).includes(persisted.tab)) return persisted.tab as Tab
    return 'tracks'
  })

  // OYM source: Liked Songs vs a specific playlist (URI / picker)
  const [sourceKind, setSourceKind] = useState<MusicSourceKind>('liked')
  const [playlistUriInput, setPlaylistUriInput] = useState('')
  const [userPlaylists, setUserPlaylists] = useState<SpotifyPlaylistItem[]>([])
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null)
  const [sourceLabel, setSourceLabel] = useState('Your Saved Tracks')
  const syncInFlight = useRef(false)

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
  const [binSearch, setBinSearch] = useState('')

  const [advanced, setAdvanced] = useState<AdvancedFilters>(() => persisted?.advanced ?? EMPTY_FILTERS)

  // User-defined bins (genre-keyword rules, persisted locally)
  const [customBins, setCustomBins] = useState<CustomBinRule[]>(() => loadCustomBins())
  const [customLabel, setCustomLabel] = useState('')
  const [customKeywords, setCustomKeywords] = useState('')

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
  const [viewName, setViewName] = useState('')

  const snapshotView = () => ({
    search,
    sliders: { minBpm, maxBpm, minEnergy, maxEnergy, minValence, maxValence, minDance, maxDance, minPop, maxPop },
    activeCategory,
    activeBinId,
    sorts: sorts.map((s) => ({ key: s.key, direction: s.direction })),
    advanced,
  })
  const saveCurrentView = () => {
    const view = createSavedView(viewName, snapshotView())
    if (!view || savedViews.length >= MAX_SAVED_VIEWS) return
    setSavedViews((current) => [...current, view])
    setViewName('')
  }
  const applySavedView = (id: string) => {
    const view = savedViews.find((v) => v.id === id)
    if (!view) return
    setSearch(view.search)
    setAdvanced(sanitizeFilters(view.advanced))
    const s = view.sliders
    if (typeof s.minBpm === 'number') setMinBpm(s.minBpm)
    if (typeof s.maxBpm === 'number') setMaxBpm(s.maxBpm)
    if (typeof s.minEnergy === 'number') setMinEnergy(s.minEnergy)
    if (typeof s.maxEnergy === 'number') setMaxEnergy(s.maxEnergy)
    if (typeof s.minValence === 'number') setMinValence(s.minValence)
    if (typeof s.maxValence === 'number') setMaxValence(s.maxValence)
    if (typeof s.minDance === 'number') setMinDance(s.minDance)
    if (typeof s.maxDance === 'number') setMaxDance(s.maxDance)
    if (typeof s.minPop === 'number') setMinPop(s.minPop)
    if (typeof s.maxPop === 'number') setMaxPop(s.maxPop)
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

  // Advanced Filters & Sliders
  const [search, setSearch] = useState(() => searchParams.get('q') || persisted?.search || '')
  const [showSliders, setShowSliders] = useState(false)
  const [minBpm, setMinBpm] = useState<number>(persisted?.sliders?.minBpm ?? 50)
  const [maxBpm, setMaxBpm] = useState<number>(persisted?.sliders?.maxBpm ?? 210)
  const [minEnergy, setMinEnergy] = useState<number>(persisted?.sliders?.minEnergy ?? 0)
  const [maxEnergy, setMaxEnergy] = useState<number>(persisted?.sliders?.maxEnergy ?? 100)
  const [minValence, setMinValence] = useState<number>(persisted?.sliders?.minValence ?? 0)
  const [maxValence, setMaxValence] = useState<number>(persisted?.sliders?.maxValence ?? 100)
  const [minDance, setMinDance] = useState<number>(persisted?.sliders?.minDance ?? 0)
  const [maxDance, setMaxDance] = useState<number>(persisted?.sliders?.maxDance ?? 100)
  const [minPop, setMinPop] = useState<number>(persisted?.sliders?.minPop ?? 0)
  const [maxPop, setMaxPop] = useState<number>(persisted?.sliders?.maxPop ?? 100)

  // Selection & Staging
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set(persisted?.selectedIds ?? []))
  const [sorts, setSorts] = useState<{ key: SortKey; direction: 1 | -1 }[]>(() => {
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
    persisted?.stagingSortOrder && VALID_STAGING_ORDERS.includes(persisted.stagingSortOrder)
      ? persisted.stagingSortOrder
      : 'natural'
  )
  const [stagingOrder, setStagingOrder] = useState<string[] | null>(persisted?.stagingOrder ?? null)
  const [playingId, setPlayingId] = useState<string | null>(null)
  // 'full' = Web Playback SDK device (Premium), 'preview' = 30s clip element
  const [playingKind, setPlayingKind] = useState<'full' | 'preview' | null>(null)
  const [playerDeviceId, setPlayerDeviceId] = useState<string | null>(null)
  const [isPremium, setIsPremium] = useState<boolean | null>(null)
  // Spotify answers 403 to accounts that are not on the app's allowlist
  const [notAllowed, setNotAllowed] = useState(false)
  const [lastSelectedIndex, setLastSelectedIndex] = useState<number | null>(null)
  const [isSavingPlaylist, setIsSavingPlaylist] = useState(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  // Auto-Playlist Wizard Modal state
  const [wizardOpen, setWizardOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [whatsNewOpen, setWhatsNewOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [playlistTarget, setPlaylistTarget] = useState<PlaylistTargetState | null>(null)
  const [playlistEditorOpen, setPlaylistEditorOpen] = useState(false)
  const restoreInputRef = useRef<HTMLInputElement | null>(null)

  const downloadBackup = () => {
    void exportBackup()
      .then((json) => {
        const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `cartridge-backup-${new Date().toISOString().slice(0, 10)}.json`
        a.click()
        window.setTimeout(() => URL.revokeObjectURL(url), 4000)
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
  const [wizardConfig, setWizardConfig] = useState({
    title: 'Cartridge: Curated Flow',
    description: 'Auto-generated with Cartridge smart flow curator',
    genre: 'all',
    decade: 'all',
    bpm: 'all',
    energy: 'all',
    mood: 'all',
    flowOrder: 'bpm_ramp' as 'bpm_ramp' | 'energy_ramp' | 'newest' | 'popularity' | 'shuffle',
    limit: 50,
  })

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
      // The cache holds whatever was synced last: restore that source too,
      // so its name is right and the next sync does not swap collections.
      void getLastSync().then((last) => {
        if (!last) return
        setSourceKind(last.kind)
        setSourceLabel(last.kind === 'all' ? t('allMusic') : last.label)
        if (last.playlistId) {
          setSelectedPlaylistId(last.playlistId)
          setPlaylistUriInput(`spotify:playlist:${last.playlistId}`)
        }
      })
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

  // Fetch live track count + user playlists from Spotify (once per session).
  // NOTE: tracks.length is intentionally not a dep — re-fetching on every
  // sync step would spam the API and risk rate-limiting mid-sync.
  useEffect(() => {
    if (token) {
      getSavedTracksCount()
        .then((total) => setSpotifyLiveCount(total))
        .catch(() => {})
      getAllUserPlaylists()
        .then((lists) => setUserPlaylists(lists))
        .catch(() => {})
    }
    if (!isDemo) {
      getLastSync()
        .then((row) => setLastSync(row))
        .catch(() => {})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, isDemo])

  // Full-track playback: detect Premium, then connect a Web Playback device.
  // Anything failing here stays invisible — 30s previews keep working.
  useEffect(() => {
    if (!token) {
      teardownPlayer()
      setPlayerDeviceId(null)
      setIsPremium(null)
      setNotAllowed(false)
      setPlayingId(null)
      setPlayingKind(null)
      return
    }
    let cancelled = false
    getCurrentUser()
      .then((user) => {
        if (cancelled) return
        setNotAllowed(false)
        if (user.product && user.product !== 'premium') {
          setIsPremium(false)
        } else {
          ensurePlayer()
            .then((id) => {
              if (cancelled) return
              setPlayerDeviceId(id)
              setIsPremium(id !== null)
            })
            .catch(() => {})
        }
      })
      .catch((error: unknown) => {
        if (!cancelled && error instanceof SpotifyApiError && error.status === 403) setNotAllowed(true)
      })
    return () => {
      cancelled = true
    }
  }, [token])

  // Sync function behind a stable ref so auto-sync effect never loops.
  // Assigned in an effect (not during render) to avoid render-phase writes.
  const syncRef = useRef<() => Promise<void>>(async () => {})
  const doSync = async (kindOverride?: MusicSourceKind, playlistIdOverride?: string | null) => {
    if (!token) {
      setNotice({ message: 'Connect Spotify first to sync your songs.', type: 'info' })
      return
    }
    if (syncInFlight.current) return
    syncInFlight.current = true
    setNotice(null)
    setSyncProgress({ percent: 0, tracks: 0, phase: 'Starting sync...' })
    let warningMsg = ''

    try {
      const kind = kindOverride ?? sourceKind
      if (kind === 'liked') {
        const syncedTracks = await syncSavedTracks(
          (progress) => setSyncProgress(progress),
          (warning) => {
            warningMsg = warning
          }
        )
        setTracks(syncedTracks)
        setSpotifyLiveCount(syncedTracks.length)
        setSourceLabel('Your Saved Tracks')
        saveSnapshot(Object.fromEntries(syncedTracks.map((tr) => [tr.id, `${tr.name} — ${tr.artist}`])))
        getLastSync().then(setLastSync).catch(() => {})
        setSyncProgress(null)
        setNotice({
          message: warningMsg || `Successfully synced ${syncedTracks.length.toLocaleString()} songs into Organize Your Music categories!`,
          type: warningMsg ? 'info' : 'success',
        })
        if (!warningMsg) notifySyncDone(`Synced ${syncedTracks.length.toLocaleString()} songs.`)
      } else if (kind === 'playlist') {
        const rawId = playlistIdOverride ?? selectedPlaylistId ?? parsePlaylistId(playlistUriInput)
        if (!rawId) {
          setSyncProgress(null)
          setNotice({ message: 'Paste a playlist link, URI or ID first (open.spotify.com/playlist/...).', type: 'info' })
          syncInFlight.current = false
          return
        }
        const result = await syncPlaylistTracks(
          rawId,
          (progress) => setSyncProgress(progress),
          (warning) => {
            warningMsg = warning
          }
        )
        setTracks(result.tracks)
        setSelectedPlaylistId(rawId)
        setSourceLabel(result.playlistName)
        saveSnapshot(Object.fromEntries(result.tracks.map((tr) => [tr.id, `${tr.name} — ${tr.artist}`])))
        getLastSync().then(setLastSync).catch(() => {})
        setSyncProgress(null)
        setNotice({
          message: warningMsg || `Organized "${result.playlistName}": ${result.tracks.length.toLocaleString()} tracks sorted into bins!`,
          type: warningMsg ? 'info' : 'success',
        })
        if (!warningMsg) notifySyncDone(`Organized "${result.playlistName}": ${result.tracks.length} tracks.`)
      } else if (kind === 'all') {
        const result = await syncAllTracks(
          (progress) => setSyncProgress(progress),
          (warning) => {
            warningMsg = warning
          }
        )
        setTracks(result.tracks)
        // No single live count covers liked + every playlist — hide the badge.
        setSpotifyLiveCount(null)
        setSourceLabel(t('allMusic'))
        saveSnapshot(Object.fromEntries(result.tracks.map((tr) => [tr.id, `${tr.name} — ${tr.artist}`])))
        getLastSync().then(setLastSync).catch(() => {})
        setSyncProgress(null)
        setNotice({
          message:
            warningMsg ||
            `Organized everything: ${result.tracks.length.toLocaleString()} unique tracks from Liked Songs + ${result.playlistCount} playlists!`,
          type: warningMsg ? 'info' : 'success',
        })
        if (!warningMsg) notifySyncDone(`Organized everything: ${result.tracks.length} tracks.`)
      }
    } catch (error) {
      setSyncProgress(null)
      const message = error instanceof Error ? error.message : 'Could not sync.'
      // Dead/expired sessions (or missing scopes after an app update)
      // get a one-click recovery path.
      const needsReconnect = /expir|reconnect|connect spotify|scope/i.test(message)
      setNotice({
        message,
        type: 'error',
        ...(needsReconnect
          ? { action: { label: 'Reconnect Spotify', onClick: () => loginWithSpotify(true) } }
          : {}),
      })
    } finally {
      syncInFlight.current = false
    }
  }
  useEffect(() => {
    syncRef.current = () => doSync()
  })
  const sync = () => {
    // Ask once, inside the click gesture, so completion pings are allowed.
    try {
      if ('Notification' in window && Notification.permission === 'default') {
        void Notification.requestPermission().catch(() => {})
      }
    } catch {
      // ignore
    }
    void doSync()
  }

  const notifySyncDone = (message: string) => {
    try {
      if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
        new Notification('Cartridge', { body: message })
      }
    } catch {
      // ignore
    }
  }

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
        sliders: {
          minBpm, maxBpm, minEnergy, maxEnergy, minValence, maxValence,
          minDance, maxDance, minPop, maxPop,
        },
        activeCategory,
        activeBinId,
        sorts,
        advanced,
      })
    }, 500)
    return () => window.clearTimeout(id)
  }, [isDemo, selectedIds, stagingSortOrder, stagingOrder, playlistName, playlistDescription, tab, search, minBpm, maxBpm, minEnergy, maxEnergy, minValence, maxValence, minDance, maxDance, minPop, maxPop, activeCategory, activeBinId, sorts, advanced])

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

// Auto‑sync once when the Spotify liked‑songs count differs from the local cache (liked source only)
const autoSyncedRef = useRef(false)
useEffect(() => {
  if (!isDemo && token && sourceKind === 'liked' && spotifyLiveCount !== null && spotifyLiveCount !== tracks.length && !autoSyncedRef.current && !syncInFlight.current) {
    autoSyncedRef.current = true
    void getLastSync().then((last) => {
      if (!last || last.kind === 'liked') void syncRef.current()
    })
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [token, spotifyLiveCount])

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

  // Current category bins
  const currentCategoryBins = useMemo(() => {
    const base = allOYMBins[activeCategory] || []
    const list = binSort === 'name' ? [...base].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })) : base
    if (!binSearch.trim()) return list
    const q = binSearch.toLowerCase()
    return list.filter((b) => b.label.toLowerCase().includes(q) || genreLabel(b.label, lang).toLowerCase().includes(q))
  }, [allOYMBins, activeCategory, binSearch, binSort, lang])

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
    setMinBpm(50)
    setMaxBpm(210)
    setMinEnergy(0)
    setMaxEnergy(100)
    setMinValence(0)
    setMaxValence(100)
    setMinDance(0)
    setMaxDance(100)
    setMinPop(0)
    setMaxPop(100)
    setAdvanced(EMPTY_FILTERS)
  }

  const isFiltersApplied =
    search ||
    minBpm > 50 ||
    maxBpm < 210 ||
    minEnergy > 0 ||
    maxEnergy < 100 ||
    minValence > 0 ||
    maxValence < 100 ||
    minDance > 0 ||
    maxDance < 100 ||
    minPop > 0 ||
    maxPop < 100 ||
    activeFilterCount(advanced) > 0

  // Filtered tracks based on bin, multi-filters, and search
  const filteredTracks = useMemo(
    () =>
      queryTracks(
        tracks,
        {
          search,
          sliders: { minBpm, maxBpm, minEnergy, maxEnergy, minValence, maxValence, minDance, maxDance, minPop, maxPop },
          advanced,
          binTrackIds: activeBinTrackIds,
          sorts,
        },
        binIndex
      ),
    [tracks, activeBinTrackIds, search, minBpm, maxBpm, minEnergy, maxEnergy, minValence, maxValence, minDance, maxDance, minPop, maxPop, sorts, advanced, binIndex]
  )

  const virtual = useVirtualRows(filteredTracks.length, ROW_HEIGHT)
  const hasPopularity = useMemo(() => tracks.some((tr) => tr.popularity >= 0), [tracks])
  const hasEstimates = useMemo(() => tracks.some((tr) => tr.audioEstimated), [tracks])
  const hiddenColumnCss = COLUMNS.filter(([name]) => hiddenColumns.includes(name) || (name === 'POP' && !hasPopularity))
    .map(([, n]) => `.table-wrap tr:not(.spacer) > :nth-child(${n}){display:none}`)
    .join('')

  // Selected tracks for staging with optional order (incl. DJ flow order)
  const stagedTracks = useMemo(() => {
    const list = tracks.filter((t) => selectedIds.has(t.id))
    if (stagingOrder) {
      const pos = new Map(stagingOrder.map((id, i) => [id, i]))
      return [...list].sort((a, b) => (pos.get(a.id) ?? Infinity) - (pos.get(b.id) ?? Infinity))
    }
    if (stagingSortOrder === 'bpm_asc') {
      return [...list].sort((a, b) => (a.audioFeatures?.tempo || 0) - (b.audioFeatures?.tempo || 0))
    }
    if (stagingSortOrder === 'bpm_desc') {
      return [...list].sort((a, b) => (b.audioFeatures?.tempo || 0) - (a.audioFeatures?.tempo || 0))
    }
    if (stagingSortOrder === 'energy_ramp') {
      return [...list].sort((a, b) => (a.audioFeatures?.energy || 0) - (b.audioFeatures?.energy || 0))
    }
    if (stagingSortOrder === 'popularity') {
      return [...list].sort((a, b) => b.popularity - a.popularity)
    }
    if (stagingSortOrder === 'newest') {
      return [...list].sort((a, b) => new Date(b.addedAt).getTime() - new Date(a.addedAt).getTime())
    }
    return list
  }, [tracks, selectedIds, stagingSortOrder, stagingOrder])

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

  // Audio preview playback (30s clips)
  const startPreviewAudio = (track: Track) => {
    if (!track.previewUrl) return
    if (playingKind === 'full') void pauseFullPlayback()
    audioRef.current?.pause()
    const audio = new Audio(track.previewUrl)
    audio.onended = () => {
      setPlayingId(null)
      setPlayingKind(null)
    }
    audio.onerror = () => {
      if (audioRef.current === audio) {
        audioRef.current = null
        setPlayingId(null)
        setPlayingKind(null)
      }
    }
    audioRef.current = audio
    // play() rejects (autoplay policy, missing preview...): reset the UI
    // instead of leaving the row stuck in "playing" state.
    void Promise.resolve(audio.play()).catch(() => {
      if (audioRef.current === audio) {
        audioRef.current = null
        setPlayingId(null)
        setPlayingKind(null)
      }
    })
    setPlayingId(track.id)
    setPlayingKind('preview')
  }

  // Unified play toggle: full track when a Premium device is ready,
  // 30s preview clip otherwise.
  const playPreview = (track: Track) => {
    if (playingId === track.id) {
      if (playingKind === 'full') {
        void pauseFullPlayback()
        const dev = getPlayerDeviceId()
        if (dev) void pauseDevicePlayback(dev).catch(() => {})
      } else {
        audioRef.current?.pause()
      }
      setPlayingId(null)
      setPlayingKind(null)
      return
    }
    const mode = decidePlaybackMode(track, playerDeviceId !== null, isPremium)
    if (mode === 'none') return
    if (mode === 'full' && playerDeviceId) {
      audioRef.current?.pause()
      audioRef.current = null
      const dev = playerDeviceId
      void playUrisOnDevice(dev, [track.uri])
        .then(() => {
          setPlayingId(track.id)
          setPlayingKind('full')
        })
        .catch(() => {
          // device hiccup or stale scopes — fall back to the preview clip
          startPreviewAudio(track)
        })
      return
    }
    startPreviewAudio(track)
  }

  // Multi-select tracks (shift-range aware)
  const selectTrack = (index: number, shift: boolean) => {
    setSelectedIds((current) => {
      const next = new Set(current)
      const range = shift && lastSelectedIndex !== null ? [Math.min(lastSelectedIndex, index), Math.max(lastSelectedIndex, index)] : [index, index]
      for (let i = range[0]; i <= range[1]; i++) {
        const id = filteredTracks[i]?.id
        if (id) {
          if (next.has(id) && range[0] === range[1]) {
            next.delete(id)
          } else {
            next.add(id)
          }
        }
      }
      return next
    })
  }

  const updateSort = (key: SortKey) => {
    setSorts((current) => {
      const [primary, ...rest] = current
      if (primary?.key === key) return [{ key, direction: primary.direction === 1 ? -1 : 1 }, ...rest]
      return [{ key, direction: -1 as const }, ...current.filter((item) => item.key !== key)].slice(0, 5)
    })
  }

  const sortMark = (key: SortKey) => (sorts[0]?.key === key ? (sorts[0].direction === 1 ? ' ↑' : ' ↓') : '')
  const sortState = (key: SortKey) => (sorts[0]?.key === key ? (sorts[0].direction === 1 ? 'ascending' : 'descending') : undefined)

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
    if (!filteredTracks.length) return
    const esc = (value: string | number | null | undefined) =>
      `"${String(value ?? '').replace(/"/g, '""')}"`
    const header = [
      'Title', 'Artist', 'Album', 'Top Genre', 'Year', 'Added', 'BPM',
      'Energy %', 'Dance %', 'Valence %', 'Popularity', 'Duration', 'Spotify ID', 'Tags', 'Imported key',
    ]
    const lines = filteredTracks.map((tr) =>
      [
        tr.name,
        tr.artist,
        tr.album,
        tr.artistGenres[0] || '',
        tr.year ?? '',
        tr.addedAt,
        tr.audioFeatures ? Math.round(tr.audioFeatures.tempo) : '',
        tr.audioFeatures ? Math.round(tr.audioFeatures.energy * 100) : '',
        tr.audioFeatures ? Math.round(tr.audioFeatures.danceability * 100) : '',
        tr.audioFeatures ? Math.round(tr.audioFeatures.valence * 100) : '',
        tr.popularity >= 0 ? tr.popularity : '',
        `${Math.floor(tr.durationMs / 60000)}:${String(Math.floor(tr.durationMs / 1000) % 60).padStart(2, '0')}`,
        tr.id,
        tags[tr.id]?.join('; ') ?? '',
        tr.measured?.key !== undefined ? camelot(tr.measured.key, tr.measured.mode ?? 1) : '',
      ]
        .map(esc)
        .join(',')
    )
    const blob = new Blob([`﻿${[header.map(esc).join(','), ...lines].join('\r\n')}`], {
      type: 'text/csv;charset=utf-8',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'cartridge-export.csv'
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 4000)
  }

  // Auto-Playlist Wizard Filter & Generation
  const wizardMatchingTracks = useMemo(() => {
    const base = tracks.filter((t) => {
      if (wizardConfig.genre !== 'all' && !t.artistGenres.some((g) => g.toLowerCase() === wizardConfig.genre.toLowerCase())) {
        return false
      }
      if (wizardConfig.decade !== 'all' && t.decade !== wizardConfig.decade) {
        return false
      }
      if (!trackMatchesMood(t, wizardConfig.mood)) return false
      const bpm = t.audioFeatures?.tempo || 120
      if (wizardConfig.bpm === 'slow' && bpm >= 90) return false
      if (wizardConfig.bpm === 'moderate' && (bpm < 90 || bpm >= 120)) return false
      if (wizardConfig.bpm === 'fast' && bpm < 120) return false

      const energy = t.audioFeatures?.energy !== undefined ? t.audioFeatures.energy : 0.5
      if (wizardConfig.energy === 'chill' && energy >= 0.45) return false
      if (wizardConfig.energy === 'high' && energy < 0.65) return false

      return true
    })
    if (wizardConfig.flowOrder === 'shuffle') return fisherYates(base).slice(0, wizardConfig.limit)
    return base
      .sort((a, b) => {
        if (wizardConfig.flowOrder === 'bpm_ramp') {
          return (a.audioFeatures?.tempo || 0) - (b.audioFeatures?.tempo || 0)
        }
        if (wizardConfig.flowOrder === 'energy_ramp') {
          return (a.audioFeatures?.energy || 0) - (b.audioFeatures?.energy || 0)
        }
        if (wizardConfig.flowOrder === 'newest') {
          return new Date(b.addedAt).getTime() - new Date(a.addedAt).getTime()
        }
        if (wizardConfig.flowOrder === 'popularity') {
          return b.popularity - a.popularity
        }
        return 0
      })
      .slice(0, wizardConfig.limit)
  }, [tracks, wizardConfig])

  const executeWizardPlaylistCreation = async () => {
    await createAndExportPlaylist(wizardConfig.title, wizardMatchingTracks, wizardConfig.description)
    setWizardOpen(false)
  }

  // One-click preset export: filter + sort + save, no manual config needed
  const applyPresetPlaylistCreation = async (preset: PlaylistPreset) => {
    const picked = tracks.filter(preset.filter).sort(preset.sort).slice(0, wizardConfig.limit)
    await createAndExportPlaylist(preset.suggestedPlaylistTitle, picked, preset.suggestedDescription)
    setWizardOpen(false)
  }

  // Active bin title details
  const activeBinTitle = activeBinObject
    ? `${binName(activeBinObject)} (${activeBinObject.trackCount} tracks / ${activeBinObject.artistCount} artists)`
    : `All Tracks (${tracks.length.toLocaleString()} tracks / ${new Set(tracks.map((t) => t.artist)).size} artists)`

  // Unique decades for wizard
  const uniqueDecades = useMemo(() => {
    const set = new Set<string>()
    tracks.forEach((t) => {
      if (t.decade) set.add(t.decade)
    })
    return [...set].sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
  }, [tracks])

  // Unique genres for wizard
  const topGenresList = useMemo(() => {
    const countMap = new Map<string, number>()
    tracks.forEach((t) => {
      t.artistGenres.forEach((g) => {
        countMap.set(g, (countMap.get(g) || 0) + 1)
      })
    })
    return [...countMap.entries()].sort((a, b) => b[1] - a[1]).slice(0, 60)
  }, [tracks])

  const featureTracks = filteredTracks.filter((t) => t.audioFeatures)
  const avgBpm = featureTracks.length ? Math.round(featureTracks.reduce((sum, t) => sum + (t.audioFeatures?.tempo || 0), 0) / featureTracks.length) : null
  const avgEnergy = featureTracks.length ? Math.round((featureTracks.reduce((sum, t) => sum + (t.audioFeatures?.energy || 0), 0) / featureTracks.length) * 100) : null
  const avgValence = featureTracks.length ? Math.round((featureTracks.reduce((sum, t) => sum + (t.audioFeatures?.valence || 0), 0) / featureTracks.length) * 100) : null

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
                  teardownPlayer()
                  audioRef.current?.pause()
                  setPlayingId(null)
                  setPlayingKind(null)
                  setToken(null)
                  setSpotifyLiveCount(null)
                  // Privacy: disconnecting also wipes the on-device track
                  // cache so nothing personal stays behind on shared machines.
                  setTracks([])
                  setSelectedIds(new Set())
                  setStagingOrder(null)
                  setSyncProgress(null)
                  setNotice({ message: 'Disconnected. Local track cache cleared.', type: 'info' })
                  clearSnapshot()
                  setLastSync(null)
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

      <div className="toolbar">
      {/* OYM Source picker: What do you want to organize? */}
      <div className="source-bar">
        <div className="source-group">
          <span className="source-label">{t('whatToOrganize')}</span>
          <div className="source-pills">
            <button
              className={`source-btn ${sourceKind === 'liked' ? 'active' : ''}`}
              onClick={() => setSourceKind('liked')}
            >
              {t('likedSongs')}
            </button>
            <button
              className={`source-btn ${sourceKind === 'playlist' ? 'active' : ''}`}
              onClick={() => setSourceKind('playlist')}
            >
              {t('specificPlaylist')}
            </button>
            <button
              className={`source-btn ${sourceKind === 'all' ? 'active' : ''}`}
              onClick={() => setSourceKind('all')}
            >
              {t('allMusic')}
            </button>
          </div>
        </div>
        {sourceKind === 'playlist' && (
          <div className="source-playlist-row">
            <input
              className="source-input"
              placeholder={t('playlistPlaceholder')}
              value={playlistUriInput}
              onChange={(e) => setPlaylistUriInput(e.target.value)}
            />
            {Array.isArray(userPlaylists) && userPlaylists.length > 0 && (
              <select
                className="source-select"
                value={selectedPlaylistId || ''}
                onChange={(e) => {
                  setSelectedPlaylistId(e.target.value || null)
                  const found = userPlaylists.find((p) => p.id === e.target.value)
                  if (found) setPlaylistUriInput(found.uri)
                }}
              >
                <option value="">{t('pickPlaylist')} ({userPlaylists.length})...</option>
                {userPlaylists.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name ?? 'Untitled'} ({p.tracks?.total ?? 0})
                  </option>
                ))}
              </select>
            )}
            <button className="button button-accent" onClick={() => doSync('playlist')} disabled={!token || syncProgress !== null}>
              <Music2 size={14} /> {t('organizeMusic')}
            </button>
          </div>
        )}
      </div>

      {/* Sync status + library actions */}
      <div className="loading-strip">
        <div className="sync-info">
          {syncProgress ? (
            <>
              <strong>{syncProgress.percent}%</strong>
              <div className="loading-track">
                <div style={{ width: `${syncProgress.percent}%` }} />
              </div>
              <span>{syncProgress.phase || `${syncProgress.tracks.toLocaleString()} tracks synced`}</span>
            </>
          ) : (
            <>
              <span>
                {tracks.length ? `${tracks.length.toLocaleString()} tracks · ${sourceLabel}` : 'Connect Spotify to organize your music'}
                {!isDemo && lastSync && tracks.length > 0 && (
                  <> · {t('syncedAt')} {new Date(lastSync.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</>
                )}
              </span>
              {sourceKind === 'liked' && spotifyLiveCount !== null && spotifyLiveCount !== tracks.length && tracks.length > 0 && (
                <span className="sync-badge-outdated">
                  <RefreshCw size={11} /> Spotify has {spotifyLiveCount.toLocaleString()} songs ({spotifyLiveCount - tracks.length > 0 ? `+${spotifyLiveCount - tracks.length} new` : 'out of sync'})
                </span>
              )}
            </>
          )}
        </div>

        {!syncProgress && (
          <div className="toolbar-actions">
            <input
              ref={restoreInputRef}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(e) => {
                restoreBackupFile(e.target.files?.[0])
                e.target.value = ''
              }}
            />
            {!isDemo && (
              <Menu label={t('library')}>
                {lastSync && tracks.length > 0 && token && (
                  <button onClick={() => setWhatsNewOpen(true)}>
                    <Sparkles size={13} /> {t('whatsNewTitle')}
                  </button>
                )}
                <button onClick={downloadBackup} disabled={!tracks.length}>
                  <Download size={13} /> {t('backup')}
                </button>
                <button onClick={() => restoreInputRef.current?.click()}>
                  <RefreshCw size={13} /> {t('restore')}
                </button>
                {token && (
                  <button onClick={() => setHistoryOpen(true)}>
                    <History size={13} /> {t('syncHistory')}
                  </button>
                )}
              </Menu>
            )}
            <button className="sync-button" onClick={sync} disabled={!token}>
              <RefreshCw size={13} /> {sourceKind === 'playlist' ? t('organizeThis') : sourceKind === 'all' ? t('organizeEverything') : spotifyLiveCount && spotifyLiveCount > tracks.length ? t('syncNew') : t('fullSync')}
            </button>
          </div>
        )}
      </div>

      </div>

      {notAllowed && !isDemo && (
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
        {/* Left Bins Sidebar */}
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
              <span className="bin-count">{tracks.length}</span>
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
              {/* Multi-Dimensional Filter Bar */}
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
                        <input type="checkbox" checked={!hiddenColumns.includes(name)} onChange={() => toggleColumn(name)} /> {name}
                      </label>
                    ))}
                  </Menu>
                  <div className="saved-view-form">
                    <input placeholder={t('viewNamePh')} value={viewName} maxLength={60} onChange={(e) => setViewName(e.target.value)} />
                    <button className="button button-light" disabled={!viewName.trim()} onClick={saveCurrentView} title={t('saveCurrentView')}>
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
                        <button onClick={() => applySavedView(v.id)}>{v.name}</button>
                        <button
                          title={v.link ? `${t('updateSmart')}: ${v.link.playlistName}` : t('linkSmart')}
                          aria-label={v.link ? `${t('updateSmart')}: ${v.link.playlistName}` : t('linkSmart')}
                          disabled={!tracks.length || syncProgress !== null}
                          onClick={() => openSmartPlaylist(v)}
                        >
                          {v.link ? <RefreshCw size={11} /> : <Link2 size={11} />}
                        </button>
                        <button title={t('deleteView')} onClick={() => deleteSavedView(v.id)}>
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                {showSliders && (
                  <div className="filter-drawer">
                    <div className="filter-sliders-grid">
                      <DualRange label="BPM" min={50} max={210} value={[minBpm, maxBpm]} onChange={(a, b) => { setMinBpm(a); setMaxBpm(b) }} />
                      <DualRange label="Energy" unit="%" min={0} max={100} value={[minEnergy, maxEnergy]} onChange={(a, b) => { setMinEnergy(a); setMaxEnergy(b) }} />
                      <DualRange label="Valence" unit="%" min={0} max={100} value={[minValence, maxValence]} onChange={(a, b) => { setMinValence(a); setMaxValence(b) }} />
                      <DualRange label="Danceability" unit="%" min={0} max={100} value={[minDance, maxDance]} onChange={(a, b) => { setMinDance(a); setMaxDance(b) }} />
                      {hasPopularity && (
                        <DualRange label="Popularity" min={0} max={100} value={[minPop, maxPop]} onChange={(a, b) => { setMinPop(a); setMaxPop(b) }} />
                      )}
                    </div>
                    <RangeFilters filters={advanced} onChange={setAdvanced} />
                  </div>
                )}
              </div>

              {hasEstimates && (
                <p className="estimate-note">
                  ≈ {t('estimateNote')}
                  {Object.keys(measured).length > 0 && ` ${t('measuredNote')}`}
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

              {/* Full Organize Your Music Data Table */}
              {!isMobile && (
              <div className="table-wrap" ref={virtual.ref}>
                <style>{hiddenColumnCss}</style>
                <table>
                  <thead>
                    <tr>
                      <th style={{ width: 25 }}>#</th>
                      <th style={{ width: 25 }}>SEL</th>
                      <th style={{ width: 25 }}>▶</th>
                      <th onClick={() => updateSort('name')} aria-sort={sortState('name')}>TITLE{sortMark('name')}</th>
                      <th onClick={() => updateSort('artist')} aria-sort={sortState('artist')}>ARTIST{sortMark('artist')}</th>
                      <th>TOP GENRE</th>
                      <th onClick={() => updateSort('year')} aria-sort={sortState('year')}>YEAR{sortMark('year')}</th>
                      <th onClick={() => updateSort('addedAt')} aria-sort={sortState('addedAt')}>ADDED{sortMark('addedAt')}</th>
                      <th onClick={() => updateSort('bpm')} aria-sort={sortState('bpm')}>BPM{sortMark('bpm')}</th>
                      <th onClick={() => updateSort('energy')} aria-sort={sortState('energy')}>NRGY{sortMark('energy')}</th>
                      <th onClick={() => updateSort('danceability')} aria-sort={sortState('danceability')}>DNC{sortMark('danceability')}</th>
                      <th onClick={() => updateSort('valence')} aria-sort={sortState('valence')}>VAL{sortMark('valence')}</th>
                      <th onClick={() => updateSort('acousticness')} aria-sort={sortState('acousticness')}>ACOU{sortMark('acousticness')}</th>
                      <th onClick={() => updateSort('speechiness')} aria-sort={sortState('speechiness')}>SPCH{sortMark('speechiness')}</th>
                      <th onClick={() => updateSort('loudness')} aria-sort={sortState('loudness')}>LOUD{sortMark('loudness')}</th>
                      <th onClick={() => updateSort('liveness')} aria-sort={sortState('liveness')}>LIVE{sortMark('liveness')}</th>
                      <th onClick={() => updateSort('popularity')} aria-sort={sortState('popularity')}>POP{sortMark('popularity')}</th>
                      <th onClick={() => updateSort('duration')} aria-sort={sortState('duration')}>DUR{sortMark('duration')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {virtual.padTop > 0 && (
                      <tr className="spacer" style={{ height: virtual.padTop }}><td colSpan={18} /></tr>
                    )}
                    {filteredTracks.slice(virtual.start, virtual.end).map((track, offset) => {
                      const index = virtual.start + offset
                      return (
                      <tr className={selectedIds.has(track.id) ? 'row-selected' : ''} key={track.id}>
                        <td style={{ color: 'var(--text-muted)', fontSize: 10 }}>{index + 1}</td>
                        <td>
                          <input
                            type="checkbox"
                            checked={selectedIds.has(track.id)}
                            onChange={(event) => {
                              selectTrack(index, event.nativeEvent instanceof MouseEvent && event.nativeEvent.shiftKey)
                              setLastSelectedIndex(index)
                            }}
                          />
                        </td>
                        <td>
                          <TrackPlayButton
                            track={track}
                            size={10}
                            playing={playingId === track.id}
                            playingKind={playingKind}
                            fullReady={playerDeviceId !== null}
                            isPremium={isPremium}
                            onPlay={() => playPreview(track)}
                          />
                        </td>
                        <td className="title-cell">
                          <span className="title-wrap">
                            {track.albumImageUrl ? (
                              <img src={track.albumImageUrl} alt="" className="album-thumb" loading="lazy" />
                            ) : (
                              <span className="album-thumb album-thumb-fallback">
                                <Music2 size={12} />
                              </span>
                            )}
                            <span className="title-text">{track.name}</span>
                            {tags[track.id] && (
                              <span className="track-tag" title={tags[track.id].join(', ')}>
                                {tags[track.id][0]}
                                {tags[track.id].length > 1 && ` +${tags[track.id].length - 1}`}
                              </span>
                            )}
                          </span>
                        </td>
                        <td className="artist-cell" title={track.artist}>{track.artist}</td>
                        <td className="genre-cell">{track.artistGenres[0] ? genreLabel(track.artistGenres[0], lang) : '—'}</td>
                        <td>{track.year || '—'}</td>
                        <td>{new Date(track.addedAt).toLocaleDateString()}</td>
                        <td
                          className={track.measured?.tempo ? 'measured' : undefined}
                          title={track.measured?.key !== undefined ? camelot(track.measured.key, track.measured.mode ?? 1) : undefined}
                        >
                          {track.audioFeatures ? Math.round(track.audioFeatures.tempo) : '—'}
                        </td>
                        <td>{track.audioFeatures ? `${Math.round(track.audioFeatures.energy * 100)}%` : '—'}</td>
                        <td>{track.audioFeatures ? `${Math.round(track.audioFeatures.danceability * 100)}%` : '—'}</td>
                        <td>{track.audioFeatures ? `${Math.round(track.audioFeatures.valence * 100)}%` : '—'}</td>
                        <td>{track.audioFeatures ? `${Math.round(track.audioFeatures.acousticness * 100)}%` : '—'}</td>
                        <td>{track.audioFeatures ? `${Math.round(track.audioFeatures.speechiness * 100)}%` : '—'}</td>
                        <td>{track.audioFeatures ? `${track.audioFeatures.loudness.toFixed(1)} dB` : '—'}</td>
                        <td>{track.audioFeatures ? `${Math.round(track.audioFeatures.liveness * 100)}%` : '—'}</td>
                        <td>{track.popularity >= 0 ? track.popularity : '—'}</td>
                        <td>{`${Math.floor(track.durationMs / 60000)}:${String(Math.floor(track.durationMs / 1000) % 60).padStart(2, '0')}`}</td>
                      </tr>
                      )
                    })}
                    {virtual.padBottom > 0 && (
                      <tr className="spacer" style={{ height: virtual.padBottom }}><td colSpan={18} /></tr>
                    )}
                  </tbody>
                </table>

                {!filteredTracks.length && (
                  <div className="empty">
                    <Music2 size={32} />
                    <strong>No matching tracks found</strong>
                    <span>Try clearing search filters or changing the active bin.</span>
                  </div>
                )}
              </div>
              )}

              {/* Mobile card list (replaces the wide table on small screens) */}
              {isMobile && (
              <div className="track-cards">
                {filteredTracks.slice(0, mobileLimit).map((track, index) => (
                  <div
                    className={`track-card ${selectedIds.has(track.id) ? 'selected' : ''}`}
                    key={track.id}
                    onClick={(event) => {
                      if ((event.target as HTMLElement).closest('button,input')) return
                      selectTrack(index, event.shiftKey)
                      setLastSelectedIndex(index)
                    }}
                  >
                    {track.albumImageUrl ? (
                      <img src={track.albumImageUrl} alt="" className="track-card-art" loading="lazy" />
                    ) : (
                      <span className="track-card-art track-card-fallback">
                        <Music2 size={16} />
                      </span>
                    )}
                    <div className="track-card-main">
                      <strong>{track.name}</strong>
                      <small>{track.artist}</small>
                      <div className="track-card-meta">
                        <span>{track.artistGenres[0] || '—'}</span>
                        <span>{track.audioFeatures ? `${Math.round(track.audioFeatures.tempo)} BPM` : '—'}</span>
                        <span>{track.audioFeatures ? `${Math.round(track.audioFeatures.energy * 100)}% NRG` : ''}</span>
                        <span>{track.year || ''}</span>
                        {tags[track.id]?.map((name) => <span key={name} className="track-tag">{name}</span>)}
                      </div>
                    </div>
                    <div className="track-card-side">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(track.id)}
                        onChange={(event) => {
                          selectTrack(index, event.nativeEvent instanceof MouseEvent && event.nativeEvent.shiftKey)
                          setLastSelectedIndex(index)
                        }}
                        aria-label={`Select ${track.name}`}
                      />
                      <TrackPlayButton
                        track={track}
                        size={12}
                        playing={playingId === track.id}
                        playingKind={playingKind}
                        fullReady={playerDeviceId !== null}
                        isPremium={isPremium}
                        onPlay={() => playPreview(track)}
                      />
                    </div>
                  </div>
                ))}
                {!filteredTracks.length && (
                  <div className="empty">
                    <Music2 size={32} />
                    <strong>No matching tracks found</strong>
                    <span>Try clearing search filters or changing the active bin.</span>
                  </div>
                )}
                {filteredTracks.length > mobileLimit && (
                  <button className="button button-light load-more" onClick={() => setMobileLimit((n) => n + MOBILE_PAGE)}>
                    {t('loadMore')} ({(filteredTracks.length - mobileLimit).toLocaleString()})
                  </button>
                )}
              </div>
              )}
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
              void sync()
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
        <div className="modal-overlay" onClick={() => setWizardOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>
                <Sparkles size={18} color="var(--accent)" /> {t('wizardTitle')}
              </h2>
              <button className="modal-close" onClick={() => setWizardOpen(false)}>
                <X size={18} />
              </button>
            </div>

            <div className="modal-body">
              <div className="modal-field">
                <label>{t('quickStart')}</label>
                <div className="preset-grid">
                  {PLAYLIST_PRESETS.filter((preset) => tracks.some(preset.filter)).map((preset) => {
                    const count = tracks.filter(preset.filter).length
                    return (
                      <button
                        key={preset.id}
                        className="preset-chip"
                        title={preset.description}
                        disabled={!count || isSavingPlaylist}
                        onClick={() => applyPresetPlaylistCreation(preset)}
                      >
                        <strong>{preset.name}</strong>
                        <span>{count} tracks</span>
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="modal-field">
                <label>{t('playlistName')}</label>
                <input
                  value={wizardConfig.title}
                  onChange={(e) => setWizardConfig({ ...wizardConfig, title: e.target.value })}
                  placeholder="e.g. 130 BPM Workout Flow"
                />
              </div>

              <div className="modal-field">
                <label>{t('description')}</label>
                <input
                  value={wizardConfig.description}
                  onChange={(e) => setWizardConfig({ ...wizardConfig, description: e.target.value })}
                  placeholder="e.g. Energy build playlist created with Cartridge"
                />
              </div>

              <div className="modal-grid-2">
                <div className="modal-field">
                  <label>{t('genre')}</label>
                  <select
                    value={wizardConfig.genre}
                    onChange={(e) => setWizardConfig({ ...wizardConfig, genre: e.target.value })}
                  >
                    <option value="all">{t('allGenres')}</option>
                    {topGenresList.map(([genre, count]) => (
                      <option key={genre} value={genre}>
                        {genre} ({count})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="modal-field">
                  <label>{t('decade')}</label>
                  <select
                    value={wizardConfig.decade}
                    onChange={(e) => setWizardConfig({ ...wizardConfig, decade: e.target.value })}
                  >
                    <option value="all">{t('allDecades')}</option>
                    {uniqueDecades.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="modal-grid-2">
                <div className="modal-field">
                  <label>{t('bpmTempo')}</label>
                  <select
                    value={wizardConfig.bpm}
                    onChange={(e) => setWizardConfig({ ...wizardConfig, bpm: e.target.value })}
                  >
                    <option value="all">{t('anyTempo')}</option>
                    <option value="slow">Slow (&lt; 90 BPM)</option>
                    <option value="moderate">Moderate (90-120 BPM)</option>
                    <option value="fast">Fast (120+ BPM)</option>
                  </select>
                </div>

                <div className="modal-field">
                  <label>{t('energy')}</label>
                  <select
                    value={wizardConfig.energy}
                    onChange={(e) => setWizardConfig({ ...wizardConfig, energy: e.target.value })}
                  >
                    <option value="all">{t('anyEnergy')}</option>
                    <option value="chill">Chill (&lt; 45%)</option>
                    <option value="high">High Energy (65%+)</option>
                  </select>
                </div>
              </div>

              <div className="modal-grid-2">
                <div className="modal-field">
                  <label>{t('mood')}</label>
                  <select
                    value={wizardConfig.mood}
                    onChange={(e) => setWizardConfig({ ...wizardConfig, mood: e.target.value })}
                  >
                    <option value="all">{t('anyMood')}</option>
                    <option value="amped">Amped</option>
                    <option value="danceable">Danceable</option>
                    <option value="chill">Chill</option>
                    <option value="anger">Anger</option>
                    <option value="sad">Sad</option>
                    <option value="happy">Happy</option>
                  </select>
                </div>

                <div className="modal-field">
                  <label>{t('trackLimit')}</label>
                  <select
                    value={wizardConfig.limit}
                    onChange={(e) => setWizardConfig({ ...wizardConfig, limit: Number(e.target.value) })}
                  >
                    <option value={20}>20 Tracks</option>
                    <option value={30}>30 Tracks</option>
                    <option value={50}>50 Tracks</option>
                    <option value={100}>100 Tracks</option>
                    <option value={9999}>All Matching</option>
                  </select>
                </div>
              </div>

              <div className="modal-grid-2">
                <div className="modal-field" style={{ gridColumn: '1 / -1' }}>
                  <label>{t('flowOrdering')}</label>
                  <select
                    value={wizardConfig.flowOrder}
                    onChange={(e) =>
                      setWizardConfig({
                        ...wizardConfig,
                        flowOrder: e.target.value as 'bpm_ramp' | 'energy_ramp' | 'newest' | 'popularity' | 'shuffle',
                      })
                    }
                  >
                    <option value="bpm_ramp">BPM ramp — slow to fast</option>
                    <option value="energy_ramp">Energy ramp — builds up</option>
                    <option value="newest">Recently added first</option>
                    <option value="popularity">Most popular first</option>
                    <option value="shuffle">Shuffle</option>
                  </select>
                </div>
              </div>

              <div className="matching-preview-badge">
                <span>{t('matching')} {sourceKind === 'liked' ? t('likedSongsSrc') : sourceLabel}:</span>
                <strong>{wizardMatchingTracks.length} {t('tracksReady')}</strong>
              </div>
            </div>

            <div className="modal-footer">
              <button className="button button-light" onClick={() => setWizardOpen(false)}>
                {t('cancel')}
              </button>
              <button
                className="button button-accent"
                disabled={!wizardMatchingTracks.length || isSavingPlaylist}
                onClick={executeWizardPlaylistCreation}
              >
                <Music2 size={15} /> {isSavingPlaylist ? t('saving') : t('createSave')}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  )
}

function StagingView({
  tracks,
  name,
  description,
  setName,
  setDescription,
  sortOrder,
  setSortOrder,
  onOptimize,
  flowOptimized,
  onMove,
  onSave,
  onAddToExisting,
  onTag,
  onClear,
  onRemove,
  isSaving,
}: {
  tracks: Track[]
  name: string
  description: string
  setName: (name: string) => void
  setDescription: (description: string) => void
  sortOrder: string
  setSortOrder: (order: string) => void
  onOptimize: () => void
  flowOptimized: boolean
  onMove: (from: number, to: number) => void
  onSave: () => void
  onAddToExisting: () => void
  onTag: () => void
  onClear: () => void
  onRemove: (id: string) => void
  isSaving: boolean
}) {
  const t = useT()
  const flow = useMemo(() => flowScore(tracks), [tracks])
  const transitions = useMemo(() => transitionScores(tracks), [tracks])
  return (
    <section className="staging">
      <div className="staging-heading">
        <div>
          <p className="kicker">{t('readyToExport')}</p>
          <h2>{t('stagingTitle')} ({tracks.length} {t('tracks')})</h2>
          <p>{t('stagingSub')}</p>
          {flow !== null && (
            <p className="flow-badge" title="Average smoothness of back-to-back transitions">
              <Wand2 size={13} /> {t('djFlow')}: <strong>{flow}/100 · {flowLabel(flow)}</strong>
              {flowOptimized && <span className="flow-optimized">{t('optimized')}</span>}
            </p>
          )}
        </div>
        <div className="staging-heading-actions">
          <button
            className="button button-light"
            onClick={onOptimize}
            disabled={tracks.length < 3}
            title="Reorder for the smoothest back-to-back mixes"
          >
            <Wand2 size={14} /> {t('optimizeFlow')}
          </button>
          <button className="button button-light" onClick={onTag} disabled={!tracks.length}>
            <Tag size={14} /> {t('tagSelected')}
          </button>
          <button className="text-button" onClick={onClear} disabled={!tracks.length}>
            <X size={14} /> {t('clearSelection')}
          </button>
        </div>
      </div>

      <div className="playlist-save">
        <label>
          {t('playlistName')}
          <input value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label>
          {t('description')}
          <input value={description} onChange={(event) => setDescription(event.target.value)} />
        </label>
        <label style={{ maxWidth: 200 }}>
          {t('sortOrder')}
          <select value={sortOrder} onChange={(e) => setSortOrder(e.target.value)}>
            <option value="natural">{t('naturalOrder')}</option>
            <option value="bpm_asc">BPM ramp — slow to fast</option>
            <option value="bpm_desc">BPM — fast to slow</option>
            <option value="energy_ramp">Energy ramp</option>
            <option value="popularity">Most popular first</option>
            <option value="newest">Recently added first</option>
          </select>
        </label>
        <button className="button button-accent" onClick={onSave} disabled={!tracks.length || isSaving}>
          <Music2 size={15} /> {isSaving ? t('savingToSpotify') : t('saveToSpotify')}
        </button>
        <button className="button button-light" onClick={onAddToExisting} disabled={!tracks.length || isSaving}>
          <ListPlus size={15} /> {t('addToExisting')}
        </button>
      </div>

      <div className="staging-list">
        {tracks.slice(0, MAX_STAGING_ROWS).map((track, index) => {
          const score = transitions[index]
          return (
          <div
            className="staging-track"
            key={track.id}
            draggable
            style={{ cursor: 'grab' }}
            title="Drag to reorder"
            onDragStart={(e) => {
              e.dataTransfer.setData('text/plain', String(index))
              e.dataTransfer.effectAllowed = 'move'
            }}
            onDragOver={(e) => {
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
            }}
            onDrop={(e) => {
              e.preventDefault()
              const from = Number(e.dataTransfer.getData('text/plain'))
              if (Number.isInteger(from)) onMove(from, index)
            }}
          >
            <span className="staging-pos">
              {score !== null && score !== undefined && (
                <i
                  className={`flow-dot ${score >= 70 ? 'good' : score >= 45 ? 'ok' : 'bad'}`}
                  title={`Transition into this track: ${score}/100`}
                />
              )}
              {String(index + 1).padStart(2, '0')}
            </span>
            <strong>{track.name}</strong>
            <small>
              {track.artist} · {track.album}
            </small>
            <b className={track.measured?.tempo ? 'measured' : undefined}>
              {track.audioFeatures ? `${Math.round(track.audioFeatures.tempo)} BPM` : '—'}
              {track.measured?.key !== undefined && ` · ${camelot(track.measured.key, track.measured.mode ?? 1)}`}
            </b>
            <button
              style={{ background: 'none', border: 0, cursor: 'pointer', color: 'var(--text-muted)' }}
              title="Remove from staging"
              onClick={() => onRemove(track.id)}
            >
              <X size={14} />
            </button>
          </div>
          )
        })}

        {!tracks.length && (
          <div className="empty">
            <Music2 size={32} />
            <strong>{t('nothingStaged')}</strong>
            <span>{t('nothingStagedSub')}</span>
          </div>
        )}
        {tracks.length > MAX_STAGING_ROWS && (
          <div className="truncated-notice">
            Showing the first {MAX_STAGING_ROWS} matching tracks.
          </div>
        )}
      </div>
    </section>
  )
}

function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

function TrackPlayButton({
  track,
  size,
  playing,
  playingKind,
  fullReady,
  isPremium,
  onPlay,
}: {
  track: Track
  size: number
  playing: boolean
  playingKind: 'full' | 'preview' | null
  fullReady: boolean
  isPremium: boolean | null
  onPlay: () => void
}) {
  const mode = decidePlaybackMode(track, fullReady, isPremium)
  const title = playing
    ? playingKind === 'full'
      ? 'Pause full track'
      : 'Pause preview'
    : mode === 'full'
      ? 'Play full track (Spotify Premium)'
      : mode === 'preview'
        ? 'Play 30s preview'
        : 'No playback available'
  return (
    <button
      className="table-play"
      title={title}
      aria-label={title}
      disabled={mode === 'none'}
      onClick={onPlay}
    >
      {playing ? '||' : <Play size={size} fill="currentColor" />}
    </button>
  )
}

class StudioErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidCatch(error: Error) {
    console.error('[studio] render failed:', error)
  }
  render() {
    if (this.state.error) {
      return (
        <main className="app-frame">
          <div className="empty">
            <strong>Something broke while rendering the studio</strong>
            <span style={{ maxWidth: 560 }}>{String(this.state.error?.message || this.state.error)}</span>
            <span>Copy this message and send it over — it pinpoints the bug.</span>
            <button
              className="button button-accent"
              onClick={() => this.setState({ error: null })}
            >
              Try again
            </button>
          </div>
        </main>
      )
    }
    return this.props.children
  }
}

export default function App() {
  return (
    <BrowserRouter>
      <ScrollToTop />
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route
          path="/app"
          element={
            <StudioErrorBoundary>
              <Studio />
            </StudioErrorBoundary>
          }
        />
        <Route path="/callback" element={<Callback />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </BrowserRouter>
  )
}
