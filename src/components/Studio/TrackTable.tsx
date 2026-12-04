import { useState, type Dispatch, type SetStateAction } from 'react'
import { Music2 } from 'lucide-react'
import { useLang, useT } from '../../lib/i18n'
import { genreLabel } from '../../lib/oym/genres'
import type { Sort, SortKey } from '../../lib/studio/applyView'
import { COLUMNS } from '../../lib/studio/columns'
import { camelot } from '../../lib/studio/measured'
import type { TagMap } from '../../lib/studio/tags'
import type { Track } from '../../lib/types'
import { useMediaQuery, useVirtualRows } from './hooks'
import TrackPlayButton from './TrackPlayButton'
import type { Playback } from './usePlayback'

// OYM parity: render a window of rows, always export the full selection
const ROW_HEIGHT = 40
const MOBILE_PAGE = 100

/** The filtered tracks: a virtualized table, or cards on small screens. */
export default function TrackTable({
  tracks: filteredTracks,
  selectedIds,
  setSelectedIds,
  sorts,
  setSorts,
  tags,
  hiddenColumns,
  hasPopularity,
  playback,
}: {
  tracks: Track[]
  selectedIds: Set<string>
  setSelectedIds: Dispatch<SetStateAction<Set<string>>>
  sorts: Sort[]
  setSorts: Dispatch<SetStateAction<Sort[]>>
  tags: TagMap
  hiddenColumns: string[]
  hasPopularity: boolean
  playback: Playback
}) {
  const t = useT()
  const { lang } = useLang()
  const isMobile = useMediaQuery('(max-width: 640px)')
  const { ref: attachScroller, start, end, padTop, padBottom } = useVirtualRows(filteredTracks.length, ROW_HEIGHT)
  const [mobileLimit, setMobileLimit] = useState(MOBILE_PAGE)
  const [lastSelectedIndex, setLastSelectedIndex] = useState<number | null>(null)
  const hiddenColumnCss = COLUMNS.filter(([name]) => hiddenColumns.includes(name) || (name === 'POP' && !hasPopularity))
    .map(([, n]) => `.table-wrap tr:not(.spacer) > :nth-child(${n}){display:none}`)
    .join('')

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

  return (
    <>
      {!isMobile && (
      <div className="table-wrap" ref={attachScroller}>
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
            {padTop > 0 && (
              <tr className="spacer" style={{ height: padTop }}><td colSpan={18} /></tr>
            )}
            {filteredTracks.slice(start, end).map((track, offset) => {
              const index = start + offset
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
                    playing={playback.playingId === track.id}
                    playingKind={playback.playingKind}
                    fullReady={playback.fullReady}
                    isPremium={playback.isPremium}
                    onPlay={() => playback.toggle(track)}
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
            {padBottom > 0 && (
              <tr className="spacer" style={{ height: padBottom }}><td colSpan={18} /></tr>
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
                playing={playback.playingId === track.id}
                playingKind={playback.playingKind}
                fullReady={playback.fullReady}
                isPremium={playback.isPremium}
                onPlay={() => playback.toggle(track)}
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
  )
}
