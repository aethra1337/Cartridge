import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Check, RotateCcw, Trash2, Undo2, X } from 'lucide-react'
import { useT } from '../../lib/i18n'
import { spotifyBackend, type PlaylistBackend, type UndoRecord } from '../../lib/playlist/backend'
import { applyEdit, entryKey, isRemovable, planMoves, sameOrder, undoEdit } from '../../lib/playlist/edit'
import type { PlaylistEntry } from '../../lib/spotify/api'
import type { Track } from '../../lib/types'

const PAGE = 200
const SLOW_MOVES = 150

type Row = PlaylistEntry & { row: number }
type SortBy = 'title' | 'artist' | 'bpm' | 'reverse'

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** Remove and reorder songs of a playlist. Nothing is written before the second confirmation. */
export default function PlaylistEditorModal({
  tracks,
  backend = spotifyBackend,
  note,
  onClose,
}: {
  tracks: Track[]
  backend?: PlaylistBackend
  note?: string
  onClose: () => void
}) {
  const t = useT()
  // Any other backend is the demo: the wording must not claim Spotify changes
  const pretend = backend !== spotifyBackend
  const saving = t(pretend ? 'savingDemo' : 'savingToSpotify')
  const [playlists, setPlaylists] = useState<Awaited<ReturnType<PlaylistBackend['list']>> | null>(null)
  const [choice, setChoice] = useState('')
  const [loaded, setLoaded] = useState<{ id: string; rows: Row[] } | null>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [removed, setRemoved] = useState<Set<number>>(new Set())
  const [limit, setLimit] = useState(PAGE)
  const [dragged, setDragged] = useState<number | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [undo, setUndo] = useState<UndoRecord | null>(() => backend.loadUndo())
  const [reload, setReload] = useState(0)

  const bpm = useMemo(() => new Map(tracks.map((tr) => [tr.uri, tr.audioFeatures?.tempo ?? 0])), [tracks])

  useEffect(() => {
    let cancelled = false
    backend
      .list()
      .then((lists) => {
        if (!cancelled) setPlaylists(lists)
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(messageOf(e))
      })
    return () => {
      cancelled = true
    }
  }, [backend])

  useEffect(() => {
    if (!choice) return
    let cancelled = false
    backend
      .entries(choice)
      .then((entries) => {
        if (cancelled) return
        const next = entries.map((entry, row) => ({ ...entry, row }))
        setLoaded({ id: choice, rows: next })
        setRows(next)
        setRemoved(new Set())
        setLimit(PAGE)
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(messageOf(e))
      })
    return () => {
      cancelled = true
    }
  }, [backend, choice, reload])

  const ready = loaded !== null && loaded.id === choice
  const before = useMemo(() => loaded?.rows.map(entryKey) ?? [], [loaded])
  const after = useMemo(() => rows.filter((r) => !removed.has(r.row)).map(entryKey), [rows, removed])
  const changed = ready && !sameOrder(before, after)
  const moved = useMemo(() => {
    if (!ready) return 0
    const kept = loaded.rows.filter((r) => !removed.has(r.row)).map(entryKey)
    return planMoves(kept, after).length
  }, [ready, loaded, removed, after])

  const edit = (next: Row[], nextRemoved = removed) => {
    setRows(next)
    setRemoved(nextRemoved)
    setConfirming(false)
    setDone('')
    setError('')
  }

  const move = (from: number, to: number) => {
    if (to < 0 || to >= rows.length || from === to) return
    const next = [...rows]
    next.splice(to, 0, ...next.splice(from, 1))
    edit(next)
  }

  const sortRows = (by: SortBy) => {
    const next = [...rows]
    if (by === 'reverse') next.reverse()
    else if (by === 'title') next.sort((a, b) => a.name.localeCompare(b.name))
    else if (by === 'artist') next.sort((a, b) => a.artist.localeCompare(b.artist) || a.name.localeCompare(b.name))
    else next.sort((a, b) => (bpm.get(a.uri ?? '') || Infinity) - (bpm.get(b.uri ?? '') || Infinity))
    edit(next)
  }

  /** Mark every later copy of a song for removal. */
  const removeDuplicates = () => {
    const seen = new Set<string>()
    const next = new Set(removed)
    for (const r of rows) {
      if (!r.uri || !isRemovable(r.uri) || next.has(r.row)) continue
      if (seen.has(r.uri)) next.add(r.row)
      else seen.add(r.uri)
    }
    edit(rows, next)
  }

  const run = async (task: (progress: (done: number, total: number) => void) => Promise<unknown>, success: string) => {
    setBusy(saving)
    setError('')
    setDone('')
    setConfirming(false)
    try {
      await task((n, total) => setBusy(`${saving} ${n}/${total}`))
      setDone(success)
    } catch (e) {
      setError(messageOf(e))
    } finally {
      setUndo(backend.loadUndo())
      // Always show what Spotify holds now, also after a partial write
      setLoaded(null)
      setReload((n) => n + 1)
      setBusy('')
    }
  }

  const apply = () => {
    const playlist = playlists?.find((p) => p.id === choice)
    if (!playlist) return
    void run((progress) => applyEdit(playlist, before, after, progress, backend), t(pretend ? 'playlistSavedDemo' : 'playlistSaved'))
  }

  const close = () => {
    if (busy) return
    if (changed && !window.confirm(t('discardEdits'))) return
    onClose()
  }

  return (
    <div className="modal-overlay" onClick={close}>
      <div className="modal-card modal-wide" role="dialog" aria-modal="true" aria-labelledby="playlist-editor-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 id="playlist-editor-title">{t('editPlaylist')}</h2>
          <button className="modal-close" onClick={close} disabled={Boolean(busy)} aria-label={t('done')}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {note && <p className="plot-hint">{note}</p>}
          {!playlists && !error && <p>{t('loadingPlaylists')}</p>}
          {playlists && (
            <div className="modal-field">
              <label htmlFor="playlist-editor-target">{t('targetPlaylist')}</label>
              <select
                id="playlist-editor-target"
                value={choice}
                disabled={Boolean(busy)}
                onChange={(e) => {
                  if (changed && !window.confirm(t('discardEdits'))) return
                  setChoice(e.target.value)
                  setLoaded(null)
                  setError('')
                  setDone('')
                  setConfirming(false)
                }}
              >
                <option value="">{t('choosePlaylist')}</option>
                {playlists.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.total})
                  </option>
                ))}
              </select>
            </div>
          )}

          {undo && (
            <button
              className="button button-light"
              disabled={Boolean(busy) || changed}
              onClick={() => void run((progress) => undoEdit(undo, progress, backend), t('undoDone'))}
            >
              <Undo2 size={14} /> {t('undoLast')}: {undo.name}
            </button>
          )}

          {busy && <p role="status">{busy}</p>}
          {done && (
            <p role="status">
              <Check size={13} /> {done}
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          {choice && !ready && !busy && !error && <p>{t('checkingPlaylist')}</p>}

          {ready && !busy && (
            <>
              <div className="editor-tools">
                <select aria-label={t('sortOrder')} value="" onChange={(e) => sortRows(e.target.value as SortBy)}>
                  <option value="" disabled>
                    {t('sortBy')}
                  </option>
                  <option value="title">{t('sortTitle')}</option>
                  <option value="artist">{t('sortArtist')}</option>
                  <option value="bpm">BPM</option>
                  <option value="reverse">{t('sortReverse')}</option>
                </select>
                <button className="button button-light" onClick={removeDuplicates}>
                  {t('removeRepeats')}
                </button>
                <button className="button button-light" disabled={!changed} onClick={() => edit(loaded.rows, new Set())}>
                  <RotateCcw size={13} /> {t('revert')}
                </button>
              </div>

              <ol className="editor-list">
                {rows.slice(0, limit).map((r, index) => {
                  const gone = removed.has(r.row)
                  return (
                    <li
                      key={r.row}
                      className={gone ? 'removed' : ''}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/plain', String(index))
                        setDragged(index)
                      }}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault()
                        if (dragged !== null) move(dragged, index)
                        setDragged(null)
                      }}
                    >
                      <span className="editor-pos">{index + 1}</span>
                      <span className="editor-title">
                        <strong>{r.name || t('unavailableItem')}</strong>
                        <small>{r.artist}</small>
                      </span>
                      <button aria-label={`${t('moveUp')}: ${r.name}`} disabled={index === 0} onClick={() => move(index, index - 1)}>
                        <ArrowUp size={13} />
                      </button>
                      <button aria-label={`${t('moveDown')}: ${r.name}`} disabled={index === rows.length - 1} onClick={() => move(index, index + 1)}>
                        <ArrowDown size={13} />
                      </button>
                      <button
                        aria-label={`${t(gone ? 'keepSong' : 'removeSong')}: ${r.name}`}
                        disabled={!isRemovable(entryKey(r))}
                        onClick={() => {
                          const next = new Set(removed)
                          if (!next.delete(r.row)) next.add(r.row)
                          edit(rows, next)
                        }}
                      >
                        {gone ? <Undo2 size={13} /> : <Trash2 size={13} />}
                      </button>
                    </li>
                  )
                })}
              </ol>
              {rows.length > limit && (
                <button className="button button-light" onClick={() => setLimit((n) => n + PAGE)}>
                  {t('loadMore')} ({rows.length - limit})
                </button>
              )}
            </>
          )}
        </div>

        <div className="modal-footer editor-footer">
          {changed && (
            <span>
              {removed.size} {t('willRemove')} · {moved} {t('moveSteps')}
              {moved > SLOW_MOVES && ` — ${t('slowEdit')}`}
              {confirming && <strong role="alert">{t(pretend ? 'confirmEditDemoNote' : 'confirmEditNote')}</strong>}
            </span>
          )}
          <button className="button button-light" onClick={close} disabled={Boolean(busy)}>
            {t('cancel')}
          </button>
          <button className="button button-accent" disabled={!changed || Boolean(busy)} onClick={confirming ? apply : () => setConfirming(true)}>
            {confirming ? t('confirmEdit') : t('saveChanges')}
          </button>
        </div>
      </div>
    </div>
  )
}
