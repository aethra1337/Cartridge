import { useEffect, useRef, useState } from 'react'
import type { SyncHistoryRecord } from '../../lib/cache/database'
import { getLastSync, syncAllTracks, syncPlaylistTracks, syncSavedTracks, type SyncProgress } from '../../lib/cache/hydration'
import { useT } from '../../lib/i18n'
import { getAllUserPlaylists, getSavedTracksCount, parsePlaylistId, type SpotifyPlaylistItem } from '../../lib/spotify/api'
import { loginWithSpotify } from '../../lib/spotify/auth'
import { saveSnapshot } from '../../lib/studio/librarySnapshot'
import type { Track } from '../../lib/types'
import type { Notice } from './ui'

export type MusicSourceKind = 'liked' | 'playlist' | 'all'

/** Which collection is being organized, and syncing it from Spotify. */
export function useLibrarySync({
  token,
  isDemo,
  trackCount,
  setTracks,
  setNotice,
}: {
  token: string | null
  isDemo: boolean
  trackCount: number
  setTracks: (tracks: Track[]) => void
  setNotice: (notice: Notice | null) => void
}) {
  const t = useT()
  const [lastSync, setLastSync] = useState<SyncHistoryRecord | null>(null)
  const [spotifyLiveCount, setSpotifyLiveCount] = useState<number | null>(null)
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null)
  // OYM source: Liked Songs vs a specific playlist (URI / picker)
  const [sourceKind, setSourceKind] = useState<MusicSourceKind>('liked')
  const [playlistUriInput, setPlaylistUriInput] = useState('')
  const [userPlaylists, setUserPlaylists] = useState<SpotifyPlaylistItem[]>([])
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null)
  const [sourceLabel, setSourceLabel] = useState('Your Saved Tracks')
  const syncInFlight = useRef(false)

  // The cache holds whatever was synced last: restore that source too,
  // so its name is right and the next sync does not swap collections.
  const restoreSource = () => {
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

  // Auto‑sync once when the Spotify liked‑songs count differs from the local cache (liked source only)
  const autoSyncedRef = useRef(false)
  useEffect(() => {
    if (!isDemo && token && sourceKind === 'liked' && spotifyLiveCount !== null && spotifyLiveCount !== trackCount && !autoSyncedRef.current && !syncInFlight.current) {
      autoSyncedRef.current = true
      void getLastSync().then((last) => {
        if (!last || last.kind === 'liked') void syncRef.current()
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, spotifyLiveCount])

  /** Forget everything tied to the account that just disconnected. */
  const reset = () => {
    setSpotifyLiveCount(null)
    setSyncProgress(null)
    setLastSync(null)
  }

  return {
    lastSync, spotifyLiveCount, syncProgress, sourceKind, setSourceKind, playlistUriInput, setPlaylistUriInput,
    userPlaylists, selectedPlaylistId, setSelectedPlaylistId, sourceLabel, setSourceLabel,
    sync, doSync, restoreSource, reset,
  }
}

export type LibrarySync = ReturnType<typeof useLibrarySync>
