import { useEffect, useMemo, useState } from 'react'
import { Music2, X } from 'lucide-react'
import { useT } from '../../lib/i18n'
import {
  addTracksToPlaylist,
  createPlaylist,
  getAllUserPlaylists,
  getCurrentUser,
  getPlaylistTrackIds,
  isWritablePlaylist,
  missingTracks,
  type SpotifyPlaylistItem,
} from '../../lib/spotify/api'
import type { Track } from '../../lib/types'

const NEW_PLAYLIST = 'new'
const PREVIEW_ROWS = 50

export interface PlaylistTargetResult {
  playlistId: string
  playlistName: string
  url: string
  added: number
}

const playlistUrl = (id: string) => `https://open.spotify.com/playlist/${id}`
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * Pick a playlist and append the songs it does not have yet. Nothing is written
 * until the confirm button, and nothing is ever removed or reordered.
 */
export default function PlaylistTargetModal({
  heading,
  note,
  tracks,
  target,
  linking = false,
  newPlaylistName,
  onDone,
  onUnlink,
  onClose,
}: {
  heading: string
  note?: string
  tracks: Track[]
  /** Fixed destination (updating a smart playlist). */
  target?: { id: string; name: string }
  /** Linking a view: allows a new playlist, and linking with nothing to add. */
  linking?: boolean
  newPlaylistName?: string
  onDone: (result: PlaylistTargetResult) => void
  onUnlink?: () => void
  onClose: () => void
}) {
  const t = useT()
  const [playlists, setPlaylists] = useState<SpotifyPlaylistItem[] | null>(null)
  const [choice, setChoice] = useState(target?.id ?? (linking ? NEW_PLAYLIST : ''))
  const [name, setName] = useState(newPlaylistName ?? '')
  const [existing, setExisting] = useState<{ id: string; ids: Set<string> } | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    Promise.all([getAllUserPlaylists(), getCurrentUser()])
      .then(([lists, user]) => {
        if (!cancelled) setPlaylists(lists.filter((p) => isWritablePlaylist(p, user.id)))
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(messageOf(e))
      })
    return () => {
      cancelled = true
    }
  }, [])

  // The target must be one we may write to (it can be deleted or unfollowed)
  const selected = playlists?.find((p) => p.id === choice)
  const targetGone = Boolean(target && playlists && !selected)
  const selectedId = selected?.id

  useEffect(() => {
    if (!selectedId) return
    let cancelled = false
    getPlaylistTrackIds(selectedId)
      .then((ids) => {
        if (!cancelled) setExisting({ id: selectedId, ids })
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(messageOf(e))
      })
    return () => {
      cancelled = true
    }
  }, [selectedId, attempt])

  const isNew = choice === NEW_PLAYLIST
  const pending = useMemo(() => {
    if (isNew) return missingTracks(tracks, new Set())
    return existing && existing.id === selectedId ? missingTracks(tracks, existing.ids) : null
  }, [isNew, tracks, existing, selectedId])

  const ready =
    !saving &&
    pending !== null &&
    (isNew ? Boolean(name.trim()) && pending.length > 0 : pending.length > 0 || (linking && !target))

  const confirm = async () => {
    if (!pending) return
    setSaving(true)
    setError('')
    try {
      const ids = pending.map((tr) => tr.id)
      if (isNew) {
        const created = await createPlaylist(name.trim(), ids)
        onDone({ playlistId: created.id, playlistName: name.trim(), url: created.external_urls.spotify, added: ids.length })
      } else if (selected) {
        if (ids.length) await addTracksToPlaylist(selected.id, ids)
        onDone({ playlistId: selected.id, playlistName: selected.name, url: playlistUrl(selected.id), added: ids.length })
      }
    } catch (e) {
      setError(messageOf(e))
      // Some batches may have landed: re-read so a retry never adds twice
      setExisting(null)
      setAttempt((n) => n + 1)
      setSaving(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={() => !saving && onClose()}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="playlist-target-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 id="playlist-target-title">{heading}</h2>
          <button className="modal-close" onClick={onClose} aria-label={t('cancel')} autoFocus>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {note && <p className="plot-hint">{note}</p>}
          {!playlists && !error && <p>{t('loadingPlaylists')}</p>}
          {targetGone && <p role="alert">{t('targetGone')}</p>}

          {playlists && !target && (
            <div className="modal-field">
              <label htmlFor="playlist-target">{t('targetPlaylist')}</label>
              <select
                id="playlist-target"
                value={choice}
                disabled={saving}
                onChange={(e) => {
                  setChoice(e.target.value)
                  setError('')
                }}
              >
                {linking ? (
                  <option value={NEW_PLAYLIST}>{t('newPlaylist')}</option>
                ) : (
                  <option value="">{t('choosePlaylist')}</option>
                )}
                {playlists.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.tracks.total})
                  </option>
                ))}
              </select>
            </div>
          )}

          {isNew && (
            <div className="modal-field">
              <label htmlFor="playlist-target-name">{t('playlistName')}</label>
              <input id="playlist-target-name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
            </div>
          )}

          {selectedId && !pending && !error && <p>{t('checkingPlaylist')}</p>}

          {pending && (
            <>
              <div className="matching-preview-badge">
                <span>
                  {t('matching')}: {tracks.length} · {t('alreadyThere')}: {tracks.length - pending.length}
                </span>
                <strong>
                  {pending.length} {t('toBeAdded')}
                </strong>
              </div>
              {pending.length > 0 && (
                <ul className="compare-list">
                  {pending.slice(0, PREVIEW_ROWS).map((tr) => (
                    <li key={tr.id}>
                      {tr.name} — {tr.artist}
                    </li>
                  ))}
                  {pending.length > PREVIEW_ROWS && <li>+{pending.length - PREVIEW_ROWS}</li>}
                </ul>
              )}
            </>
          )}

          {error && <p role="alert">{error}</p>}
        </div>

        <div className="modal-footer">
          {onUnlink && (
            <button className="text-button" onClick={onUnlink} disabled={saving}>
              {t('unlink')}
            </button>
          )}
          <button className="button button-light" onClick={onClose} disabled={saving}>
            {t('cancel')}
          </button>
          <button className="button button-accent" onClick={confirm} disabled={!ready}>
            <Music2 size={15} />{' '}
            {saving
              ? t('savingToSpotify')
              : pending && !pending.length && linking && !target
                ? t('linkOnly')
                : `${t('addSongs')}${pending ? ` (${pending.length})` : ''}`}
          </button>
        </div>
      </div>
    </div>
  )
}
