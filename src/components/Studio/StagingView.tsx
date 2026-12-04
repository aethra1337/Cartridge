import { useMemo } from 'react'
import { ListPlus, Music2, Tag, Wand2, X } from 'lucide-react'
import { flowLabel, flowScore, transitionScores } from '../../lib/dj/flow'
import { useT } from '../../lib/i18n'
import { camelot } from '../../lib/studio/measured'
import type { Track } from '../../lib/types'

const MAX_STAGING_ROWS = 400

export default function StagingView({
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
