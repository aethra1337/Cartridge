import { describe, expect, it } from 'vitest'
import { computeAllOYMBins } from '../oym/bins'
import { binKey, EMPTY_FILTERS, indexBins } from '../oym/filters'
import { buildDemoTracks } from '../demo/tracks'
import { missingTracks } from '../spotify/api'
import { resolveView } from './applyView'
import type { SavedView } from './savedViews'

const tracks = buildDemoTracks()
const all = computeAllOYMBins(tracks, 'Demo')
const bins = indexBins(all)
const bin = all.decades[0]

const view = (patch: Partial<SavedView> = {}): SavedView => ({
  id: 'v', name: 'View', search: '', sliders: {}, activeCategory: 'genres', activeBinId: 'all', sorts: [], ...patch,
})

describe('resolveView', () => {
  it('applies the saved bin and sort order', () => {
    const result = resolveView(tracks, view({ activeCategory: bin.category, activeBinId: bin.id, sorts: [{ key: 'name', direction: 1 }] }), bins)
    if (!result.ok) throw new Error('expected a match')
    expect(result.tracks).toHaveLength(bin.trackCount)
    const names = result.tracks.map((t) => t.name.toLowerCase())
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)))
  })

  it('refuses instead of widening when the open bin is gone', () => {
    expect(resolveView(tracks, view({ activeBinId: 'gone' }), bins)).toEqual({ ok: false, missing: ['gone'] })
  })

  it('refuses when a combined bin is gone', () => {
    const advanced = { ...EMPTY_FILTERS, include: [binKey(bin)], exclude: ['custom:gone'] }
    expect(resolveView(tracks, view({ advanced }), bins)).toEqual({ ok: false, missing: ['custom:gone'] })
  })
})

describe('missingTracks', () => {
  it('skips songs already in the playlist and repeats, keeping order', () => {
    const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'b' }]
    expect(missingTracks(list, new Set(['a']))).toEqual([{ id: 'b' }, { id: 'c' }])
  })
})
