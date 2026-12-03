import { describe, expect, it } from 'vitest'
import { computeAllOYMBins } from './bins'
import { EMPTY_FILTERS, createFilter, indexBins, sanitizeFilters, toggleBin, type AdvancedFilters } from './filters'
import { familiesFor, genreLabel } from './genres'
import { makeTracks } from '../test/factory'

const rock = makeTracks(3, { artistGenres: ['rock'], year: 1995 })
const both = makeTracks(3, { artistGenres: ['rock', 'turkish pop'], explicit: true })
const all = [...rock, ...both]
const bins = indexBins(computeAllOYMBins(all))
const run = (patch: Partial<AdvancedFilters>) => all.filter(createFilter({ ...EMPTY_FILTERS, ...patch }, bins)).length

describe('advanced filters', () => {
  it('passes everything by default', () => {
    expect(run({})).toBe(6)
  })

  it('combines included bins with any / all', () => {
    const include = ['genres:rock', 'genres:turkish pop']
    expect(run({ include, match: 'any' })).toBe(6)
    expect(run({ include, match: 'all' })).toBe(3)
  })

  it('removes excluded bins and ignores unknown keys', () => {
    expect(run({ exclude: ['genres:turkish pop'] })).toBe(3)
    expect(run({ include: ['genres:gone'] })).toBe(6)
  })

  it('applies ranges and the explicit switch', () => {
    expect(run({ ranges: { year: { min: null, max: 1999 } } })).toBe(3)
    expect(run({ explicit: 'clean' })).toBe(3)
  })

  it('never keeps a bin both included and excluded', () => {
    const included = toggleBin(EMPTY_FILTERS, 'genres:rock', 'include')
    const excluded = toggleBin(included, 'genres:rock', 'exclude')
    expect(excluded.include).toEqual([])
    expect(excluded.exclude).toEqual(['genres:rock'])
    expect(toggleBin(excluded, 'genres:rock', 'exclude').exclude).toEqual([])
  })

  it('sanitizes garbage', () => {
    expect(sanitizeFilters('x')).toEqual(EMPTY_FILTERS)
    expect(sanitizeFilters({ include: [1, 'a'], explicit: 'maybe' }).include).toEqual(['a'])
  })
})

describe('genre helpers', () => {
  it('maps micro-genres to families without confusing trap and rap', () => {
    expect(familiesFor(['trap metal']).map((f) => f.id)).toEqual(['hiphop', 'metal'])
    expect(familiesFor(['turkish pop']).map((f) => f.id)).toEqual(['pop', 'turkish'])
  })

  it('translates labels only in Turkish', () => {
    expect(genreLabel('turkish hip hop', 'tr')).toBe('türkçe hip hop')
    expect(genreLabel('turkish hip hop', 'en')).toBe('turkish hip hop')
  })
})
