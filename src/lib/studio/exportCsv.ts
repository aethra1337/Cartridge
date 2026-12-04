import type { Track } from '../types'
import { camelot } from './measured'
import type { TagMap } from './tags'

/** The shown tracks as CSV, with a byte order mark so spreadsheets read UTF-8. */
export function tracksToCsv(tracks: Track[], tags: TagMap): string {
  const esc = (value: string | number | null | undefined) =>
    `"${String(value ?? '').replace(/"/g, '""')}"`
  const header = [
    'Title', 'Artist', 'Album', 'Top Genre', 'Year', 'Added', 'BPM',
    'Energy %', 'Dance %', 'Valence %', 'Popularity', 'Duration', 'Spotify ID', 'Tags', 'Imported key',
  ]
  const lines = tracks.map((tr) =>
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
  return `\uFEFF${[header.map(esc).join(','), ...lines].join('\r\n')}`
}
