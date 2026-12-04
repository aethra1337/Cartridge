/**
 * Removing and reordering songs in an existing playlist.
 *
 * Only remove, append and move requests are used, never "replace": a write that
 * stops halfway then leaves every kept song in place, and moves keep their
 * original "added" dates.
 */
import type { PlaylistEntry } from '../spotify/api'
import { spotifyBackend, type PlaylistBackend, type UndoRecord } from './backend'

/** Stand-in for entries Spotify returns without a URI. They can only be moved. */
const UNKNOWN = '?'

export const entryKey = (entry: PlaylistEntry) => entry.uri ?? UNKNOWN

/** Local files and unavailable entries cannot be added back, so they stay. */
export const isRemovable = (key: string) => key.startsWith('spotify:track:') || key.startsWith('spotify:episode:')

type Progress = (done: number, total: number) => void

export interface Move {
  start: number
  insertBefore: number
  length: number
}

function counts(keys: string[]): Map<string, number> {
  const map = new Map<string, number>()
  for (const key of keys) map.set(key, (map.get(key) ?? 0) + 1)
  return map
}

const sameSongs = (a: string[], b: string[]) => {
  if (a.length !== b.length) return false
  const left = counts(a)
  return [...counts(b)].every(([key, n]) => left.get(key) === n)
}

export const sameOrder = (a: string[], b: string[]) => a.length === b.length && a.every((key, i) => key === b[i])

/** Range moves that turn `current` into `target`; both must hold the same songs. */
export function planMoves(current: string[], target: string[]): Move[] {
  if (!sameSongs(current, target)) throw new Error('Cannot reorder: the songs differ.')
  const work = [...current]
  const moves: Move[] = []
  for (let i = 0; i < target.length; i++) {
    if (work[i] === target[i]) continue
    const start = work.indexOf(target[i], i + 1)
    let length = 1
    while (start + length < work.length && work[start + length] === target[i + length]) length++
    work.splice(i, 0, ...work.splice(start, length))
    moves.push({ start, insertBefore: i, length })
    i += length - 1
  }
  return moves
}

const readKeys = async (backend: PlaylistBackend, playlistId: string) => (await backend.entries(playlistId)).map(entryKey)

/** Bring a playlist to `target`: remove the surplus, append the shortfall, then move. */
async function conform(backend: PlaylistBackend, playlistId: string, target: string[], onProgress?: Progress) {
  const wanted = counts(target)
  const surplus = (keys: string[]) => [...counts(keys)].filter(([key, n]) => n > (wanted.get(key) ?? 0)).map(([key]) => key)

  let keys = await readKeys(backend, playlistId)
  const extra = surplus(keys)
  if (extra.some((key) => !isRemovable(key))) throw new Error('This playlist holds items that cannot be removed safely.')
  if (extra.length) {
    // Removing a URI drops its copies; wanted ones are appended again below
    await backend.remove(playlistId, extra)
    keys = await readKeys(backend, playlistId)
    if (surplus(keys).length) throw new Error('Spotify did not remove every selected song.')
  }

  const have = counts(keys)
  const missing = [...wanted].flatMap(([key, n]) => Array<string>(Math.max(0, n - (have.get(key) ?? 0))).fill(key))
  if (missing.length) {
    if (missing.some((key) => !isRemovable(key))) throw new Error('Some items can no longer be restored.')
    await backend.add(playlistId, missing)
    keys = await readKeys(backend, playlistId)
  }

  const moves = planMoves(keys, target)
  for (const [index, move] of moves.entries()) {
    await backend.move(playlistId, move.start, move.insertBefore, move.length)
    onProgress?.(index + 1, moves.length)
  }
}

/** Apply an edit made against `before`. Refuses if the playlist changed since it was read. */
export async function applyEdit(
  playlist: { id: string; name: string },
  before: string[],
  after: string[],
  onProgress?: Progress,
  backend: PlaylistBackend = spotifyBackend
): Promise<UndoRecord> {
  if (!sameOrder(await readKeys(backend, playlist.id), before)) {
    throw new Error('The playlist changed in Spotify since it was opened. Open it again.')
  }
  const record: UndoRecord = { playlistId: playlist.id, name: playlist.name, before, after, at: Date.now() }
  // Stored before the first write, so even an interrupted edit can be undone
  if (!backend.saveUndo(record)) throw new Error('Your browser could not store an undo copy, so nothing was changed.')
  await conform(backend, playlist.id, after, onProgress)
  return record
}

/**
 * Restore the order and songs from before the edit. Refuses when songs were
 * added elsewhere since, because restoring would delete them.
 */
export async function undoEdit(record: UndoRecord, onProgress?: Progress, backend: PlaylistBackend = spotifyBackend): Promise<void> {
  const before = counts(record.before)
  const after = counts(record.after)
  const foreign = [...counts(await readKeys(backend, record.playlistId))].some(
    ([key, n]) => n > Math.max(before.get(key) ?? 0, after.get(key) ?? 0)
  )
  if (foreign) throw new Error('Songs were added to this playlist after the edit, so undo would delete them.')
  await conform(backend, record.playlistId, record.before, onProgress)
  backend.clearUndo()
}
