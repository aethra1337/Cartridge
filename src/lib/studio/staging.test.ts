import { describe, expect, it } from 'vitest'
import { buildDemoTracks } from '../demo/tracks'
import { tracksToCsv } from './exportCsv'
import { orderStaged } from './staging'

const tracks = buildDemoTracks().slice(0, 4)
const ids = (list: typeof tracks) => list.map((t) => t.id)

describe('orderStaged', () => {
  it('keeps the selection order by default and sorts without mutating it', () => {
    expect(orderStaged(tracks, 'natural', null)).toBe(tracks)
    const tempos = orderStaged(tracks, 'bpm_asc', null).map((t) => t.audioFeatures?.tempo ?? 0)
    expect(tempos).toEqual([...tempos].sort((a, b) => a - b))
    expect(ids(tracks)).toEqual(ids(buildDemoTracks().slice(0, 4)))
  })

  it('lets a manual order win, unknown songs last', () => {
    const manual = [tracks[2].id, tracks[0].id]
    expect(ids(orderStaged(tracks, 'bpm_asc', manual)).slice(0, 2)).toEqual(manual)
  })
})

describe('tracksToCsv', () => {
  it('quotes every field and includes tags', () => {
    const csv = tracksToCsv([{ ...tracks[0], name: 'Say "hi", twice' }], { [tracks[0].id]: ['a', 'b'] })
    const [header, row] = csv.split('\r\n')
    expect(header.startsWith('\uFEFF"Title"')).toBe(true)
    expect(row).toContain('"Say ""hi"", twice"')
    expect(row).toContain('"a; b"')
  })
})
