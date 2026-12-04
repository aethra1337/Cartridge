/** Where the playlist editor reads and writes: Spotify, or an in-memory demo. */
import {
  addTracksToPlaylist,
  getAllUserPlaylists,
  getCurrentUser,
  getPlaylistEntries,
  isWritablePlaylist,
  movePlaylistRange,
  removeFromPlaylist,
  type PlaylistEntry,
} from '../spotify/api'

export interface UndoRecord {
  playlistId: string
  name: string
  before: string[]
  after: string[]
  at: number
}

export interface PlaylistBackend {
  /** Playlists the user may change. */
  list(): Promise<{ id: string; name: string; total: number }[]>
  entries(playlistId: string): Promise<PlaylistEntry[]>
  add(playlistId: string, uris: string[]): Promise<void>
  remove(playlistId: string, uris: string[]): Promise<void>
  move(playlistId: string, start: number, insertBefore: number, length: number): Promise<void>
  loadUndo(): UndoRecord | null
  /** False when the undo copy could not be stored. */
  saveUndo(record: UndoRecord): boolean
  clearUndo(): void
}

const UNDO_KEY = 'cartridge.playlistUndo.v1'

export const spotifyBackend: PlaylistBackend = {
  async list() {
    const [lists, user] = await Promise.all([getAllUserPlaylists(), getCurrentUser()])
    return lists.filter((p) => isWritablePlaylist(p, user.id)).map((p) => ({ id: p.id, name: p.name, total: p.tracks.total }))
  },
  entries: (id) => getPlaylistEntries(id),
  add: (id, uris) => addTracksToPlaylist(id, uris),
  remove: (id, uris) => removeFromPlaylist(id, uris),
  move: (id, start, insertBefore, length) => movePlaylistRange(id, start, insertBefore, length),
  loadUndo() {
    try {
      const raw = JSON.parse(localStorage.getItem(UNDO_KEY) || 'null') as Partial<UndoRecord> | null
      return raw && typeof raw.playlistId === 'string' && Array.isArray(raw.before) && Array.isArray(raw.after)
        ? (raw as UndoRecord)
        : null
    } catch {
      return null
    }
  },
  saveUndo(record) {
    try {
      localStorage.setItem(UNDO_KEY, JSON.stringify(record))
      return true
    } catch {
      return false
    }
  },
  clearUndo() {
    try {
      localStorage.removeItem(UNDO_KEY)
    } catch {
      // nothing to clear
    }
  },
}
