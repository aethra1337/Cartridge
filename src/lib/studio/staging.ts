import type { Track } from '../types'

export const STAGING_ORDERS = ['natural', 'bpm_asc', 'bpm_desc', 'energy_ramp', 'popularity', 'newest']

const compare: Record<string, (a: Track, b: Track) => number> = {
  bpm_asc: (a, b) => (a.audioFeatures?.tempo || 0) - (b.audioFeatures?.tempo || 0),
  bpm_desc: (a, b) => (b.audioFeatures?.tempo || 0) - (a.audioFeatures?.tempo || 0),
  energy_ramp: (a, b) => (a.audioFeatures?.energy || 0) - (b.audioFeatures?.energy || 0),
  popularity: (a, b) => b.popularity - a.popularity,
  newest: (a, b) => new Date(b.addedAt).getTime() - new Date(a.addedAt).getTime(),
}

/** A hand-made order (drag and drop, DJ flow) wins over the chosen sort. */
export function orderStaged(tracks: Track[], order: string, manual: string[] | null): Track[] {
  if (manual) {
    const position = new Map(manual.map((id, i) => [id, i]))
    return [...tracks].sort((a, b) => (position.get(a.id) ?? Infinity) - (position.get(b.id) ?? Infinity))
  }
  return compare[order] ? [...tracks].sort(compare[order]) : tracks
}
