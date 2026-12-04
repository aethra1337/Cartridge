import { getValidAccessToken, purgeTokens } from './auth'

export class SpotifyApiError extends Error {
  readonly status: number
  readonly details: string
  constructor(status: number, details = '') {
    super(`Spotify API error (${status})${details ? `: ${details}` : '.'}`)
    this.status = status
    this.details = details
  }
}

export interface SpotifyArtist {
  name: string
}

export interface SpotifyImage {
  url: string
}

export interface SpotifyTrack {
  id: string
  uri: string
  name: string
  artists: (SpotifyArtist & { id: string })[]
  album: {
    name: string
    images: SpotifyImage[]
    release_date?: string
  }
  preview_url: string | null
  popularity?: number
  explicit: boolean
  duration_ms: number
}

export interface SavedTrack {
  added_at: string
  track: SpotifyTrack | null
}

export interface AudioFeatureResponse {
  id: string
  danceability: number
  energy: number
  valence: number
  tempo: number
  acousticness: number
  instrumentalness: number
  liveness: number
  loudness: number
  speechiness: number
  key: number
  mode: number
  time_signature: number
  duration_ms: number
}

export interface SpotifyArtistProfile {
  id: string
  name: string
  genres: string[]
}

export interface Playlist {
  id: string
  external_urls: {
    spotify: string
  }
}

async function request<T>(path: string, init?: RequestInit, attempt = 0): Promise<T> {
  const token = await getValidAccessToken()
  if (!token) throw new Error('Connect Spotify to continue.')

  const response = await fetch(`https://api.spotify.com/v1${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...init?.headers,
    },
  })

  if (response.status === 429 && attempt < 3) {
    // Back off exponentially when the header is missing; cap the wait so an
    // exhausted quota surfaces as an error instead of freezing the sync.
    const delay = Math.min(30, Number(response.headers.get('Retry-After')) || 2 ** attempt) * 1000
    await new Promise((resolve) => window.setTimeout(resolve, delay))
    return request<T>(path, init, attempt + 1)
  }

  if (!response.ok) {
    // Token revoked or expired server-side: drop the dead session so the UI
    // falls back to "connect" instead of hammering Spotify with a bad token.
    if (response.status === 401) {
      purgeTokens()
      throw new SpotifyApiError(401, 'Spotify session expired. Please reconnect.')
    }
    const body = await response.text()
    let details = ''
    try {
      const parsed = JSON.parse(body) as { error?: { message?: string } | string; message?: string }
      details = typeof parsed.error === 'string' ? parsed.error : parsed.error?.message || parsed.message || ''
    } catch {
      details = body
    }
    throw new SpotifyApiError(response.status, details || body)
  }

  return response.status === 204 ? (undefined as T) : (response.json() as Promise<T>)
}

export const getCurrentUser = () =>
  request<{ id: string; display_name: string | null; product?: string }>('/me')

export const getSavedTracksCount = async (): Promise<number> => {
  const result = await request<{ total: number }>('/me/tracks?limit=1')
  return result.total
}

export interface NewTrackInfo {
  id: string
  name: string
  artist: string
  album: string
  albumImageUrl: string | null
  addedAt: string
}

/**
 * Newest-first scan of Liked Songs until items older than `sinceIso`.
 * Returns up to `maxItems` tracks plus a hasMore flag (bounded scan).
 */
export async function getTracksAddedSince(
  sinceIso: string,
  maxItems = 50
): Promise<{ tracks: NewTrackInfo[]; hasMore: boolean }> {
  const since = new Date(sinceIso).getTime()
  const tracks: NewTrackInfo[] = []
  let offset = 0
  let hasMore = false
  for (let page = 0; page < 5; page++) {
    const chunk = await getSavedTracks(offset, 50)
    if (!chunk?.items?.length) break
    let stop = false
    for (const item of chunk.items) {
      if (!item?.track?.id) continue
      if (new Date(item.added_at).getTime() > since) {
        if (tracks.length < maxItems) {
          tracks.push({
            id: item.track.id,
            name: item.track.name,
            artist: item.track.artists.map((a) => a.name).join(', '),
            album: item.track.album.name,
            albumImageUrl: item.track.album.images[0]?.url || null,
            addedAt: item.added_at,
          })
        }
      } else {
        stop = true
        break
      }
    }
    offset += chunk.items.length
    if (stop || chunk.items.length < 50) break
    if (page === 4) hasMore = true
  }
  return { tracks, hasMore }
}

/** Start full-track playback of URIs on a Web Playback SDK device. */
export async function playUrisOnDevice(deviceId: string, uris: string[]): Promise<void> {
  await request(`/me/player/play?device_id=${encodeURIComponent(deviceId)}`, {
    method: 'PUT',
    body: JSON.stringify({ uris }),
  })
}

/** Pause device playback (best-effort companion to preview toggling). */
export async function pauseDevicePlayback(deviceId?: string): Promise<void> {
  const query = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : ''
  await request(`/me/player/pause${query}`, { method: 'PUT' })
}

export const getSavedTracks = (offset: number, limit = 50) =>
  request<{ items: SavedTrack[]; total: number }>(`/me/tracks?offset=${offset}&limit=${limit}`)

export interface SpotifyPlaylistItem {
  id: string
  name: string
  tracks: { total: number }
  images: SpotifyImage[]
  owner: { display_name: string | null; id: string }
  public: boolean | null
  collaborative: boolean
  uri: string
}

export interface PlaylistTrackItem {
  added_at: string
  track: SpotifyTrack | null
}

type RawPlaylist = Omit<SpotifyPlaylistItem, 'tracks'> & { tracks?: { total: number }; items?: { total: number } }

/** Spotify renamed a playlist's `tracks` to `items`; accept both. */
export const normalizePlaylist = (raw: RawPlaylist): SpotifyPlaylistItem => ({
  ...raw,
  tracks: { total: raw.tracks?.total ?? raw.items?.total ?? 0 },
})

export const getUserPlaylists = async (offset = 0, limit = 50) => {
  const page = await request<{ items: RawPlaylist[]; total: number; next: string | null }>(
    `/me/playlists?offset=${offset}&limit=${limit}`
  )
  return { ...page, items: (page?.items ?? []).filter(Boolean).map(normalizePlaylist) }
}

export async function getAllUserPlaylists(): Promise<SpotifyPlaylistItem[]> {
  const all: SpotifyPlaylistItem[] = []
  let offset = 0
  for (;;) {
    const page = await getUserPlaylists(offset, 50)
    if (!page.items.length) break
    all.push(...page.items)
    offset += page.items.length
    if (offset >= page.total || !page.next) break
  }
  return all
}

type RawPlaylistEntry = { added_at: string; track?: unknown; item?: unknown }

/** Entries carry the song under `item` (new) or `track` (old); episodes become null. */
export function normalizePlaylistEntry(entry: RawPlaylistEntry): PlaylistTrackItem {
  const song = [entry.item, entry.track].find(
    (value): value is SpotifyTrack => typeof value === 'object' && value !== null && 'artists' in value && 'album' in value
  )
  return { added_at: entry.added_at, track: song ?? null }
}

export async function getPlaylistTracks(playlistId: string, offset: number, limit = 50) {
  const base = `/playlists/${encodeURIComponent(playlistId)}`
  const query = `?offset=${offset}&limit=${limit}&additional_types=track`
  type Page = { items?: RawPlaylistEntry[]; total: number }
  let page: Page
  try {
    page = await request<Page>(`${base}/items${query}`)
  } catch (error) {
    // Extended-quota apps may still only serve the old path.
    if (!(error instanceof SpotifyApiError) || error.status !== 404) throw error
    page = await request<Page>(`${base}/tracks${query}`)
  }
  return { total: page?.total ?? 0, items: (page?.items ?? []).map(normalizePlaylistEntry) }
}

export const getPlaylistMeta = async (playlistId: string) =>
  normalizePlaylist(await request<RawPlaylist>(`/playlists/${encodeURIComponent(playlistId)}`))

/** Accepts raw ID, spotify:playlist:xxx, or https://open.spotify.com/playlist/xxx */
export function parsePlaylistId(input: string): string | null {
  const clean = input.trim()
  if (!clean) return null
  const uriMatch = clean.match(/spotify:playlist:([A-Za-z0-9]+)/)
  if (uriMatch) return uriMatch[1]
  const urlMatch = clean.match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?playlist\/([A-Za-z0-9]+)/)
  if (urlMatch) return urlMatch[1]
  if (/^[A-Za-z0-9]{10,}$/.test(clean)) return clean
  return null
}

/**
 * Artist genres. Tries the batch endpoint first; Development Mode apps lost it,
 * so we fall back to one request per artist. `onArtists` fires as results land
 * so callers can cache them; a rate limit stops early with a partial list.
 */
export async function getArtists(
  artistIds: string[],
  onArtists?: (found: SpotifyArtistProfile[], done: number) => Promise<void> | void
) {
  const artists: SpotifyArtistProfile[] = []
  const ids = [...new Set(artistIds.filter(Boolean))]
  let batch = true
  let index = 0

  while (index < ids.length) {
    const chunk = ids.slice(index, index + (batch ? 50 : 3))
    let found: (SpotifyArtistProfile | null)[]
    let blocked = false
    if (batch) {
      try {
        found = (await request<{ artists: (SpotifyArtistProfile | null)[] }>(`/artists?ids=${chunk.join(',')}`)).artists ?? []
      } catch (error) {
        if (error instanceof SpotifyApiError && [400, 403, 404, 410].includes(error.status)) {
          batch = false
          continue
        }
        break
      }
    } else {
      const settled = await Promise.allSettled(
        chunk.map((id) => request<SpotifyArtistProfile>(`/artists/${encodeURIComponent(id)}`))
      )
      found = settled.map((r) => (r.status === 'fulfilled' ? r.value : null))
      blocked = settled.some(
        (r) => r.status === 'rejected' && r.reason instanceof SpotifyApiError && [401, 403, 429].includes(r.reason.status)
      )
    }
    const valid = found
      .filter((a): a is SpotifyArtistProfile => Boolean(a))
      .map((a) => ({ ...a, genres: a.genres ?? [] }))
    artists.push(...valid)
    index += chunk.length
    await onArtists?.(valid, index > ids.length ? ids.length : index)
    if (blocked) break
  }
  return artists
}

export async function getAudioFeatures(trackIds: string[]) {
  const features: AudioFeatureResponse[] = []
  const uniqueIds = [...new Set(trackIds.filter(Boolean))]

  for (let index = 0; index < uniqueIds.length; index += 100) {
    const chunk = uniqueIds.slice(index, index + 100)
    try {
      const result = await request<{ audio_features: (AudioFeatureResponse | null)[] }>(
        `/audio-features?ids=${chunk.join(',')}`
      )
      if (result.audio_features) {
        features.push(...result.audio_features.filter((f): f is AudioFeatureResponse => f !== null))
      }
    } catch {
      // Handled by Audio Intelligence fallback
    }
  }
  return features
}

const toTrackUri = (item: string): string | null => {
  const clean = item.trim()
  if (clean.startsWith('spotify:track:') || clean.startsWith('spotify:episode:')) return clean
  const id = clean.replace(/[^a-zA-Z0-9]/g, '')
  return id ? `spotify:track:${id}` : null
}

/** Append songs to the end of a playlist. Never removes or reorders anything. */
export async function addTracksToPlaylist(playlistId: string, trackUrisOrIds: string[]): Promise<void> {
  const uris = trackUrisOrIds.map(toTrackUri).filter((uri): uri is string => Boolean(uri))
  for (let index = 0; index < uris.length; index += 100) {
    const body = JSON.stringify({ uris: uris.slice(index, index + 100) })
    await playlistRequest(playlistId, '', { method: 'POST', body })
  }
}

/** Call the playlist items path; extended-quota apps may still only serve `/tracks`. */
async function playlistRequest<T>(playlistId: string, query: string, init?: RequestInit, legacyBody?: string): Promise<T> {
  const base = `/playlists/${encodeURIComponent(playlistId)}`
  try {
    return await request<T>(`${base}/items${query}`, init)
  } catch (error) {
    if (!(error instanceof SpotifyApiError) || error.status !== 404) throw error
    return request<T>(`${base}/tracks${query}`, legacyBody ? { ...init, body: legacyBody } : init)
  }
}

export async function removeFromPlaylist(playlistId: string, uris: string[]): Promise<void> {
  for (let index = 0; index < uris.length; index += 100) {
    const list = uris.slice(index, index + 100).map((uri) => ({ uri }))
    await playlistRequest(playlistId, '', { method: 'DELETE', body: JSON.stringify({ items: list }) }, JSON.stringify({ tracks: list }))
  }
}

/** Move `length` entries starting at `start` so they sit before `insertBefore`. */
export async function movePlaylistRange(playlistId: string, start: number, insertBefore: number, length: number): Promise<void> {
  const body = JSON.stringify({ range_start: start, insert_before: insertBefore, range_length: length })
  await playlistRequest(playlistId, '', { method: 'PUT', body })
}

export interface PlaylistEntry {
  uri: string | null
  name: string
  artist: string
}

/** Every entry in playlist order, including episodes, local files and unavailable ones. */
export async function getPlaylistEntries(playlistId: string): Promise<PlaylistEntry[]> {
  type Song = { uri?: string; name?: string; artists?: { name: string }[] }
  type Raw = { item?: Song | null; track?: Song | boolean | null }
  const entries: PlaylistEntry[] = []
  for (;;) {
    const page = await playlistRequest<{ items?: Raw[]; total: number }>(
      playlistId,
      `?offset=${entries.length}&limit=50&additional_types=track,episode`
    )
    for (const raw of page.items ?? []) {
      const song = raw.item ?? (typeof raw.track === 'object' ? raw.track : null)
      entries.push({
        uri: song?.uri ?? null,
        name: song?.name ?? '',
        artist: song?.artists?.map((a) => a.name).join(', ') ?? '',
      })
    }
    if (!page.items?.length || entries.length >= page.total) return entries
  }
}

/** Ids of every song already in a playlist. */
export async function getPlaylistTrackIds(playlistId: string): Promise<Set<string>> {
  const ids = new Set<string>()
  let offset = 0
  for (;;) {
    const page = await getPlaylistTracks(playlistId, offset, 50)
    for (const { track } of page.items) if (track?.id) ids.add(track.id)
    offset += page.items.length
    if (!page.items.length || offset >= page.total) return ids
  }
}

/** Songs not yet in the playlist, each listed once, in their original order. */
export function missingTracks<T extends { id: string }>(tracks: T[], existing: Set<string>): T[] {
  const seen = new Set(existing)
  return tracks.filter((track) => {
    if (seen.has(track.id)) return false
    seen.add(track.id)
    return true
  })
}

export const isWritablePlaylist = (playlist: SpotifyPlaylistItem, userId: string) =>
  playlist.collaborative || playlist.owner?.id === userId

export async function createPlaylist(
  name: string,
  trackUrisOrIds: string[],
  description = 'Created with Cartridge — Organize Your Music'
): Promise<Playlist> {
  // Always private: if Spotify refuses, fail instead of publishing publicly.
  const playlist = await request<Playlist>('/me/playlists', {
    method: 'POST',
    body: JSON.stringify({ name, public: false, description }),
  })
  if (!playlist?.id) throw new Error('Could not create playlist on Spotify.')

  try {
    await addTracksToPlaylist(playlist.id, trackUrisOrIds)
  } catch (error) {
    const details = error instanceof Error ? error.message : String(error)
    throw new Error(`Playlist created, but Spotify rejected adding tracks: ${details}`)
  }
  return playlist
}
