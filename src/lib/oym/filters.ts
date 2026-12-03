/** Advanced filtering: extra attribute ranges plus include / exclude bin combinations. */
import type { Track } from '../types'
import type { OYMBin, OYMCategory } from './bins'

export const RANGE_FIELDS = [
  { key: 'acousticness', label: 'Acousticness %', min: 0, max: 100 },
  { key: 'instrumentalness', label: 'Instrumentalness %', min: 0, max: 100 },
  { key: 'speechiness', label: 'Speechiness %', min: 0, max: 100 },
  { key: 'liveness', label: 'Liveness %', min: 0, max: 100 },
  { key: 'loudness', label: 'Loudness dB', min: -60, max: 0 },
  { key: 'year', label: 'Release year', min: 1900, max: 2100 },
  { key: 'duration', label: 'Duration (min)', min: 0, max: 600 },
  { key: 'addedDays', label: 'Added in last N days', min: 0, max: 36500 },
] as const

export type RangeKey = (typeof RANGE_FIELDS)[number]['key']

export interface Range {
  min: number | null
  max: number | null
}

export interface AdvancedFilters {
  ranges: Partial<Record<RangeKey, Range>>
  explicit: 'all' | 'clean' | 'explicit'
  /** `category:binId` keys. */
  include: string[]
  exclude: string[]
  /** Whether a track must be in any or all of the included bins. */
  match: 'any' | 'all'
}

export const EMPTY_FILTERS: AdvancedFilters = { ranges: {}, explicit: 'all', include: [], exclude: [], match: 'any' }
const MAX_BIN_KEYS = 100

export const binKey = (bin: Pick<OYMBin, 'category' | 'id'>) => `${bin.category}:${bin.id}`

export function indexBins(bins: Record<OYMCategory, OYMBin[]>): Map<string, OYMBin> {
  return new Map(Object.values(bins).flat().map((bin) => [binKey(bin), bin]))
}

/** Toggle a bin in one list; a bin is never both included and excluded. */
export function toggleBin(filters: AdvancedFilters, key: string, mode: 'include' | 'exclude'): AdvancedFilters {
  const active = filters[mode].includes(key)
  const next = {
    ...filters,
    include: filters.include.filter((k) => k !== key),
    exclude: filters.exclude.filter((k) => k !== key),
  }
  if (!active) next[mode] = [...next[mode], key].slice(-MAX_BIN_KEYS)
  return next
}

export function activeFilterCount(filters: AdvancedFilters): number {
  const ranges = Object.values(filters.ranges).filter((r) => r && (r.min !== null || r.max !== null)).length
  return ranges + (filters.explicit === 'all' ? 0 : 1) + filters.include.length + filters.exclude.length
}

function valueOf(track: Track, key: RangeKey, now: number): number | null {
  const f = track.audioFeatures
  switch (key) {
    case 'loudness':
      return f?.loudness ?? null
    case 'year':
      return track.year
    case 'duration':
      return track.durationMs / 60000
    case 'addedDays':
      return (now - new Date(track.addedAt).getTime()) / 86400000
    default:
      return f ? Math.round(f[key] * 100) : null
  }
}

/** Unknown bin keys (stale saved views) are ignored rather than hiding everything. */
export function createFilter(
  filters: AdvancedFilters,
  bins: Map<string, OYMBin>,
  now = Date.now()
): (track: Track) => boolean {
  const sets = (keys: string[]) =>
    keys.flatMap((k) => {
      const bin = bins.get(k)
      return bin ? [new Set(bin.trackIds)] : []
    })
  const include = sets(filters.include)
  const exclude = sets(filters.exclude)
  const ranges = (Object.entries(filters.ranges) as [RangeKey, Range][]).filter(
    ([, r]) => r.min !== null || r.max !== null
  )

  return (track) => {
    if (filters.explicit !== 'all' && track.explicit !== (filters.explicit === 'explicit')) return false
    if (include.length) {
      const has = (set: Set<string>) => set.has(track.id)
      if (!(filters.match === 'all' ? include.every(has) : include.some(has))) return false
    }
    if (exclude.some((set) => set.has(track.id))) return false
    return ranges.every(([key, range]) => {
      const value = valueOf(track, key, now)
      if (value === null) return false
      return (range.min === null || value >= range.min) && (range.max === null || value <= range.max)
    })
  }
}

export function sanitizeFilters(raw: unknown): AdvancedFilters {
  if (!raw || typeof raw !== 'object') return EMPTY_FILTERS
  const v = raw as Partial<AdvancedFilters>
  const strings = (list: unknown) =>
    Array.isArray(list) ? list.filter((k): k is string => typeof k === 'string').slice(0, MAX_BIN_KEYS) : []
  const num = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? n : null)
  const ranges: AdvancedFilters['ranges'] = {}
  for (const { key } of RANGE_FIELDS) {
    const range = v.ranges?.[key]
    if (range) ranges[key] = { min: num(range.min), max: num(range.max) }
  }
  return {
    ranges,
    explicit: v.explicit === 'clean' || v.explicit === 'explicit' ? v.explicit : 'all',
    include: strings(v.include),
    exclude: strings(v.exclude),
    match: v.match === 'all' ? 'all' : 'any',
  }
}
