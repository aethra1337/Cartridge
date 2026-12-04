import { describe, expect, it } from 'vitest'
import { computeAllOYMBins } from '../oym/bins'
import { makeTrack } from '../test/factory'
import { addTag, deleteTag, listTags, mergeTags, MAX_TAGS, removeTag, sanitizeTags } from './tags'

describe('tags', () => {
  it('adds once, reusing the first spelling', () => {
    const map = addTag(addTag({}, ['a'], '  Gym '), ['a', 'b'], 'gym')
    expect(map).toEqual({ a: ['Gym'], b: ['Gym'] })
    expect(addTag(map, ['a'], 'GYM')).toBe(map)
    expect(addTag(map, ['a'], '   ')).toBe(map)
  })

  it('removes from some tracks or everywhere, dropping empty entries', () => {
    const map = { a: ['Gym', 'Summer'], b: ['Gym'] }
    expect(removeTag(map, ['b'], 'gym')).toEqual({ a: ['Gym', 'Summer'] })
    expect(deleteTag(map, 'Gym')).toEqual({ a: ['Summer'] })
  })

  it('caps distinct tags but still applies existing ones', () => {
    let map = {}
    for (let i = 0; i < MAX_TAGS; i++) map = addTag(map, ['a'], `t${i}`)
    expect(addTag(map, ['a'], 'one too many')).toBe(map)
    expect(listTags(addTag(map, ['b'], 't0'))[0]).toEqual({ name: 't0', count: 2 })
  })

  it('merges a backup and ignores junk', () => {
    const extra = sanitizeTags({ a: ['gym', 7, ''], b: 'nope', c: ['Chill'] })
    expect(mergeTags({ a: ['Gym'] }, extra)).toEqual({ a: ['Gym'], c: ['Chill'] })
    expect(sanitizeTags(null)).toEqual({})
  })

  it('builds a bin per tag, even for a single track', () => {
    const tracks = [makeTrack({ id: 'a' }), makeTrack({ id: 'b' })]
    const bins = computeAllOYMBins(tracks, undefined, [], { a: ['Gym'], gone: ['Old'] })
    expect(bins.tags.map((b) => [b.id, b.label, b.trackIds])).toEqual([['tag-gym', 'Gym', ['a']]])
  })
})
