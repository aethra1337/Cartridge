/** Track filtering and sorting, shared by the live table and smart playlists. */
import type { OYMBin } from '../oym/bins'
import { createFilter, EMPTY_FILTERS, sanitizeFilters, type AdvancedFilters } from '../oym/filters'
import type { Track } from '../types'
import type { SavedView } from './savedViews'

export const SORT_KEYS = [
  'name', 'artist', 'year', 'bpm', 'energy', 'danceability', 'valence',
  'acousticness', 'speechiness', 'popularity', 'duration', 'addedAt', 'loudness', 'liveness',
] as const

export type SortKey = (typeof SORT_KEYS)[number]
export type Sort = { key: SortKey; direction: 1 | -1 }

export const DEFAULT_SLIDERS = {
  minBpm: 50, maxBpm: 210,
  minEnergy: 0, maxEnergy: 100,
  minValence: 0, maxValence: 100,
  minDance: 0, maxDance: 100,
  minPop: 0, maxPop: 100,
}

export interface TrackQuery {
  search: string
  sliders: Partial<typeof DEFAULT_SLIDERS>
  advanced: AdvancedFilters
  /** Tracks of the open bin, or null for the whole library. */
  binTrackIds: Set<string> | null
  sorts: Sort[]
}

function sortValue(track: Track, key: SortKey): number | string {
  const f = track.audioFeatures
  switch (key) {
    case 'name':
      return track.name.toLowerCase()
    case 'artist':
      return track.artist.toLowerCase()
    case 'year':
      return track.year || 0
    case 'bpm':
      return f?.tempo || 0
    case 'loudness':
      return f?.loudness ?? -60
    case 'popularity':
      return track.popularity
    case 'duration':
      return track.durationMs
    case 'addedAt':
      return new Date(track.addedAt).getTime()
    default:
      return f?.[key] || 0
  }
}

export function queryTracks(tracks: Track[], query: TrackQuery, bins: Map<string, OYMBin>): Track[] {
  const passesAdvanced = createFilter(query.advanced, bins)
  const s = { ...DEFAULT_SLIDERS, ...query.sliders }
  const needle = query.search.trim() ? query.search.toLowerCase() : ''

  return tracks
    .filter((track) => {
      if (!passesAdvanced(track)) return false
      if (query.binTrackIds && !query.binTrackIds.has(track.id)) return false
      if (needle && !`${track.name} ${track.artist} ${track.album}`.toLowerCase().includes(needle)) return false

      const bpm = track.audioFeatures?.tempo || 120
      const energy = Math.round((track.audioFeatures?.energy ?? 0.5) * 100)
      const valence = Math.round((track.audioFeatures?.valence ?? 0.5) * 100)
      const dance = Math.round((track.audioFeatures?.danceability ?? 0.5) * 100)
      const pop = track.popularity

      if (bpm < s.minBpm || bpm > s.maxBpm) return false
      if (energy < s.minEnergy || energy > s.maxEnergy) return false
      if (valence < s.minValence || valence > s.maxValence) return false
      if (dance < s.minDance || dance > s.maxDance) return false
      if ((s.minPop > 0 || s.maxPop < 100) && !(pop >= s.minPop && pop <= s.maxPop)) return false
      return true
    })
    .sort((a, b) => {
      for (const sort of query.sorts) {
        const valA = sortValue(a, sort.key)
        const valB = sortValue(b, sort.key)
        const diff =
          typeof valA === 'string' && typeof valB === 'string' ? valA.localeCompare(valB) : Number(valA) - Number(valB)
        if (diff !== 0) return diff * sort.direction
      }
      return 0
    })
}

/**
 * Run a saved view against the library. Fails when a bin the view relies on is
 * gone: the live table can ignore it, but writing to a playlist must not
 * silently widen the selection.
 */
export function resolveView(
  tracks: Track[],
  view: SavedView,
  bins: Map<string, OYMBin>
): { ok: true; tracks: Track[] } | { ok: false; missing: string[] } {
  const advanced = view.advanced ? sanitizeFilters(view.advanced) : EMPTY_FILTERS
  const missing = [...advanced.include, ...advanced.exclude].filter((key) => !bins.has(key))

  let binTrackIds: Set<string> | null = null
  if (view.activeBinId !== 'all') {
    const bin =
      bins.get(`${view.activeCategory}:${view.activeBinId}`) ?? [...bins.values()].find((b) => b.id === view.activeBinId)
    if (bin) binTrackIds = new Set(bin.trackIds)
    else missing.push(view.activeBinId)
  }
  if (missing.length) return { ok: false, missing }

  const sorts = (view.sorts ?? []).filter((s): s is Sort => (SORT_KEYS as readonly string[]).includes(s.key))
  return {
    ok: true,
    tracks: queryTracks(tracks, { search: view.search ?? '', sliders: view.sliders ?? {}, advanced, binTrackIds, sorts }, bins),
  }
}
