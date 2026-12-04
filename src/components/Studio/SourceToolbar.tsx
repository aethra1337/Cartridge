import { useRef } from 'react'
import { Download, History, Music2, RefreshCw, Sparkles } from 'lucide-react'
import { useT } from '../../lib/i18n'
import { Menu } from './ui'
import type { LibrarySync } from './useLibrarySync'

/** "What do you want to organize?", sync status and library actions. */
export default function SourceToolbar({
  library,
  trackCount,
  token,
  isDemo,
  onBackup,
  onRestoreFile,
  onWhatsNew,
  onHistory,
}: {
  library: LibrarySync
  trackCount: number
  token: string | null
  isDemo: boolean
  onBackup: () => void
  onRestoreFile: (file: File | undefined) => void
  onWhatsNew: () => void
  onHistory: () => void
}) {
  const t = useT()
  const restoreInputRef = useRef<HTMLInputElement | null>(null)
  const {
    lastSync, spotifyLiveCount, syncProgress, sourceKind, setSourceKind, playlistUriInput, setPlaylistUriInput,
    userPlaylists, selectedPlaylistId, setSelectedPlaylistId, sourceLabel, sync, doSync,
  } = library

  return (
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
              {trackCount ? `${trackCount.toLocaleString()} tracks · ${sourceLabel}` : 'Connect Spotify to organize your music'}
              {!isDemo && lastSync && trackCount > 0 && (
                <> · {t('syncedAt')} {new Date(lastSync.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</>
              )}
            </span>
            {sourceKind === 'liked' && spotifyLiveCount !== null && spotifyLiveCount !== trackCount && trackCount > 0 && (
              <span className="sync-badge-outdated">
                <RefreshCw size={11} /> Spotify has {spotifyLiveCount.toLocaleString()} songs ({spotifyLiveCount - trackCount > 0 ? `+${spotifyLiveCount - trackCount} new` : 'out of sync'})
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
              onRestoreFile(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          {!isDemo && (
            <Menu label={t('library')}>
              {lastSync && trackCount > 0 && token && (
                <button onClick={onWhatsNew}>
                  <Sparkles size={13} /> {t('whatsNewTitle')}
                </button>
              )}
              <button onClick={onBackup} disabled={!trackCount}>
                <Download size={13} /> {t('backup')}
              </button>
              <button onClick={() => restoreInputRef.current?.click()}>
                <RefreshCw size={13} /> {t('restore')}
              </button>
              {token && (
                <button onClick={onHistory}>
                  <History size={13} /> {t('syncHistory')}
                </button>
              )}
            </Menu>
          )}
          <button className="sync-button" onClick={sync} disabled={!token}>
            <RefreshCw size={13} /> {sourceKind === 'playlist' ? t('organizeThis') : sourceKind === 'all' ? t('organizeEverything') : spotifyLiveCount && spotifyLiveCount > trackCount ? t('syncNew') : t('fullSync')}
          </button>
        </div>
      )}
    </div>

    </div>
  )
}
