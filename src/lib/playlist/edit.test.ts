import { beforeEach, describe, expect, it, vi } from 'vitest'

const fake = vi.hoisted(() => ({ keys: [] as string[], writes: 0 }))

vi.mock('../spotify/api', () => ({
  getPlaylistEntries: vi.fn(async () => fake.keys.map((key) => ({ uri: key === '?' ? null : key, name: key, artist: '' }))),
  removeFromPlaylist: vi.fn(async (_id: string, uris: string[]) => {
    fake.writes++
    fake.keys = fake.keys.filter((k) => !uris.includes(k))
  }),
  addTracksToPlaylist: vi.fn(async (_id: string, uris: string[]) => {
    fake.writes++
    fake.keys.push(...uris)
  }),
  movePlaylistRange: vi.fn(async (_id: string, start: number, insertBefore: number, length: number) => {
    fake.writes++
    const range = fake.keys.splice(start, length)
    fake.keys.splice(insertBefore > start ? insertBefore - length : insertBefore, 0, ...range)
  }),
}))

import { spotifyBackend } from './backend'
import { applyEdit, planMoves, undoEdit } from './edit'

const t = (id: string) => `spotify:track:${id}`
const list = (ids: string) => ids.split('').map(t)

beforeEach(() => {
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  })
  fake.writes = 0
})

describe('planMoves', () => {
  it('moves contiguous runs in one request', () => {
    expect(planMoves(list('abcd'), list('bcda'))).toEqual([{ start: 1, insertBefore: 0, length: 3 }])
    expect(planMoves(list('abc'), list('abc'))).toEqual([])
  })

  it('reaches any order, duplicates included', () => {
    const current = list('abacdeb')
    for (let round = 0; round < 50; round++) {
      const target = [...current].sort(() => Math.random() - 0.5)
      const work = [...current]
      for (const m of planMoves(current, target)) work.splice(m.insertBefore, 0, ...work.splice(m.start, m.length))
      expect(work).toEqual(target)
    }
  })

  it('rejects different songs', () => {
    expect(() => planMoves(list('ab'), list('ac'))).toThrow()
  })
})

describe('applyEdit and undoEdit', () => {
  it('removes, reorders and restores, keeping unremovable entries', async () => {
    const before = [...list('abc'), '?', ...list('ad')]
    const after = [t('d'), '?', t('a'), t('b')]
    fake.keys = [...before]
    const record = await applyEdit({ id: 'p', name: 'P' }, before, after)
    expect(fake.keys).toEqual(after)
    await undoEdit(record)
    expect(fake.keys).toEqual(before)
    expect(spotifyBackend.loadUndo()).toBeNull()
  })

  it('writes nothing when the playlist changed meanwhile', async () => {
    fake.keys = list('abz')
    await expect(applyEdit({ id: 'p', name: 'P' }, list('ab'), list('a'))).rejects.toThrow('changed')
    expect(fake.writes).toBe(0)
  })

  it('refuses an undo that would delete songs added later', async () => {
    fake.keys = list('ab')
    const record = await applyEdit({ id: 'p', name: 'P' }, list('ab'), list('a'))
    fake.keys.push(t('new'))
    await expect(undoEdit(record)).rejects.toThrow('added')
    expect(fake.keys).toEqual([t('a'), t('new')])
    expect(spotifyBackend.loadUndo()).not.toBeNull()
  })

  it('never removes a local file', async () => {
    const before = ['spotify:local:x', t('a')]
    fake.keys = [...before]
    await expect(applyEdit({ id: 'p', name: 'P' }, before, [t('a')])).rejects.toThrow('cannot be removed')
    expect(fake.keys).toEqual(before)
  })
})
