/** Ready-made extras so the demo shows tags, imported values and playlist editing. */
import type { PlaylistBackend, UndoRecord } from '../playlist/backend'
import type { MeasuredMap } from '../studio/measured'
import type { TagMap } from '../studio/tags'
import type { Track } from '../types'

const id = (n: number) => `demo-${String(n).padStart(3, '0')}`

export const DEMO_TAGS: TagMap = Object.fromEntries([
  ...[3, 18, 20, 32].map((n) => [id(n), ['Workout']]),
  ...[38, 39, 40, 41].map((n) => [id(n), ['Late night']]),
  ...[24, 42].map((n) => [id(n), ['Road trip']]),
])

// Invented "measured" values for the fictional house and synthwave tracks
export const DEMO_MEASURED: MeasuredMap = {
  [id(22)]: { tempo: 104, key: 9, mode: 0 },
  [id(24)]: { tempo: 108, key: 4, mode: 0 },
  [id(25)]: { tempo: 122, key: 0, mode: 1 },
  [id(26)]: { tempo: 124, key: 7, mode: 1 },
  [id(28)]: { tempo: 132, key: 2, mode: 0 },
}

const DEMO_PLAYLIST_ID = 'demo-playlist'
// Unordered on purpose and with one repeat, so there is something to tidy up
const DEMO_ORDER = [28, 3, 22, 41, 25, 18, 3, 24, 38, 26]

let uris = DEMO_ORDER.map((n) => `spotify:track:${id(n)}`)
let undo: UndoRecord | null = null

/** Lives in memory until the page reloads; never talks to Spotify. */
export function demoBackend(tracks: Track[]): PlaylistBackend {
  const byUri = new Map(tracks.map((t) => [t.uri, t]))
  return {
    list: async () => [{ id: DEMO_PLAYLIST_ID, name: 'Messy mix (demo)', total: uris.length }],
    entries: async () => uris.map((uri) => ({ uri, name: byUri.get(uri)?.name ?? uri, artist: byUri.get(uri)?.artist ?? '' })),
    add: async (_playlist, added) => {
      uris = [...uris, ...added]
    },
    remove: async (_playlist, removed) => {
      uris = uris.filter((uri) => !removed.includes(uri))
    },
    move: async (_playlist, start, insertBefore, length) => {
      const next = [...uris]
      const range = next.splice(start, length)
      next.splice(insertBefore > start ? insertBefore - length : insertBefore, 0, ...range)
      uris = next
    },
    loadUndo: () => undo,
    saveUndo: (record) => {
      undo = record
      return true
    },
    clearUndo: () => {
      undo = null
    },
  }
}
