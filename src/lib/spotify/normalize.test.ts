import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./auth', () => ({ getValidAccessToken: async () => 'token', purgeTokens: vi.fn() }))

import { getArtists, normalizePlaylist, normalizePlaylistEntry } from './api'

afterEach(() => vi.unstubAllGlobals())

const song = { id: 'a', artists: [], album: {} }

describe('Spotify response shapes', () => {
  it('reads the track total from either field', () => {
    const base = { id: 'p', name: 'P', images: [], owner: { id: 'o', display_name: null }, public: false, collaborative: false, uri: '' }
    expect(normalizePlaylist({ ...base, items: { total: 7 } }).tracks.total).toBe(7)
    expect(normalizePlaylist({ ...base, tracks: { total: 3 } }).tracks.total).toBe(3)
  })

  it('reads songs from `item` or `track` and drops episodes', () => {
    expect(normalizePlaylistEntry({ added_at: '', item: song }).track?.id).toBe('a')
    expect(normalizePlaylistEntry({ added_at: '', track: song }).track?.id).toBe('a')
    expect(normalizePlaylistEntry({ added_at: '', item: { id: 'episode' } }).track).toBeNull()
  })

  it('falls back to single artist requests when the batch endpoint is gone', async () => {
    vi.stubGlobal('fetch', async (url: string) =>
      url.includes('?ids=')
        ? new Response('{}', { status: 403 })
        : new Response(JSON.stringify({ id: url.split('/').pop(), name: 'x', genres: ['rock'] }))
    )
    const artists = await getArtists(['1', '2', '3', '4'])
    expect(artists.map((a) => a.id)).toEqual(['1', '2', '3', '4'])
  })
})
