import { database } from './database'
import type { Track } from '../types'
import { loadMeasured, sanitizeMeasured, saveMeasured, type MeasuredMap } from '../studio/measured'
import { loadTags, mergeTags, sanitizeTags, saveTags, type TagMap } from '../studio/tags'

export interface LibraryBackup {
  version: 1
  app: 'cartridge'
  exportedAt: string
  trackCount: number
  tracks: Track[]
  /** Absent in backups made before tagging existed. */
  tags?: TagMap
  measured?: MeasuredMap
}

function isTrack(value: unknown): value is Track {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return typeof v.id === 'string' && typeof v.uri === 'string' && typeof v.name === 'string'
}

/** Serialize the on-device library, tags and imported values (never tokens). */
export async function exportBackup(): Promise<string> {
  const tracks = await database.tracks.toArray()
  const payload: LibraryBackup = {
    version: 1,
    app: 'cartridge',
    exportedAt: new Date().toISOString(),
    trackCount: tracks.length,
    tracks,
    tags: loadTags(false),
    measured: loadMeasured(false),
  }
  return JSON.stringify(payload)
}

/** Parse + validate a backup file. Throws on corrupt/foreign payloads. */
export function parseBackup(raw: string): Track[] {
  const parsed = JSON.parse(raw) as Partial<LibraryBackup>
  if (!parsed || parsed.app !== 'cartridge' || parsed.version !== 1 || !Array.isArray(parsed.tracks)) {
    throw new Error('Not a Cartridge backup file.')
  }
  const tracks = parsed.tracks.filter(isTrack)
  if (!tracks.length) throw new Error('Backup contains no tracks.')
  return tracks
}

/** Restore a backup into IndexedDB (crash-safe: write first, drop stale after). */
export async function importBackup(raw: string): Promise<number> {
  const tracks = parseBackup(raw)
  await database.tracks.bulkPut(tracks)
  const fresh = new Set(tracks.map((t) => t.id))
  const keys = (await database.tracks.toCollection().primaryKeys()) as string[]
  const stale = keys.filter((id) => !fresh.has(id))
  if (stale.length) await database.tracks.bulkDelete(stale)
  // Merge, so restoring an older file never drops tags added since
  const extras = JSON.parse(raw) as LibraryBackup
  const tags = sanitizeTags(extras.tags)
  if (!saveTags(false, mergeTags(loadTags(false), tags))) throw new Error('Could not store the tags from this backup.')
  const measured = { ...loadMeasured(false), ...sanitizeMeasured(extras.measured) }
  if (!saveMeasured(false, measured)) throw new Error('Could not store the imported values from this backup.')
  return tracks.length
}
