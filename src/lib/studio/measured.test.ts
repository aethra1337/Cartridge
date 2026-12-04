import { describe, expect, it } from 'vitest'
import { transitionCost } from '../dj/flow'
import { makeTrack } from '../test/factory'
import { applyMeasured, camelot, decodeText, importMeasured, parseKey, parseTable } from './measured'

describe('keys', () => {
  it('reads Camelot and note names', () => {
    expect(parseKey('8A')).toEqual({ key: 9, mode: 0 })
    expect(parseKey('Am')).toEqual({ key: 9, mode: 0 })
    expect(parseKey('F# major')).toEqual({ key: 6, mode: 1 })
    expect(parseKey('Bbmin')).toEqual({ key: 10, mode: 0 })
    expect(parseKey('CM')).toEqual({ key: 0, mode: 1 })
    expect(parseKey('13A')).toBeNull()
  })

  it('round-trips the whole wheel', () => {
    for (const letter of ['A', 'B']) {
      for (let n = 1; n <= 12; n++) {
        const parsed = parseKey(`${n}${letter}`)!
        expect(camelot(parsed.key, parsed.mode)).toBe(`${n}${letter}`)
      }
    }
  })
})

describe('parseTable', () => {
  it('handles quotes, embedded delimiters and tab files', () => {
    expect(parseTable('a,b\r\n"x, y","say ""hi"""\n')).toEqual([['a', 'b'], ['x, y', 'say "hi"']])
    expect(parseTable('Title\tBPM\nOne, Two\t120')).toEqual([['Title', 'BPM'], ['One, Two', '120']])
  })

  it('decodes UTF-16 files', () => {
    const bytes = new Uint8Array([0xff, 0xfe, 0x42, 0, 0x50, 0, 0x4d, 0])
    expect(parseTable(decodeText(bytes.buffer))).toEqual([['BPM']])
  })
})

describe('importMeasured', () => {
  const tracks = [
    makeTrack({ id: 'abc', name: 'First', artist: 'Ann' }),
    makeTrack({ id: 'def', name: 'Second (Remix)', artist: 'Bo, Cy' }),
    makeTrack({ id: 'ghi', name: 'Second', artist: 'Bo, Cy' }),
  ]

  it('matches by URI, or by full title and artist', () => {
    const csv = 'Track URI,Track Name,Artist Name(s),Tempo,Key,Mode,Energy\nspotify:track:abc,x,y,128.5,9,0,0.7\n,Second (Remix),Bo;Cy,90,,,0.2\n,Unknown,Nobody,100,,,0.1'
    const result = importMeasured(csv, tracks)
    expect(result).toMatchObject({ rows: 3, matched: 2 })
    expect(result.values.abc).toEqual({ tempo: 128.5, key: 9, mode: 0, energy: 0.7 })
    expect(result.values.def).toEqual({ tempo: 90, energy: 0.2 })
    expect(result.values.ghi).toBeUndefined()
  })

  it('ignores energy on other scales and reads decimal commas', () => {
    const result = importMeasured('Title;Artist;BPM;Key;Energy\nFirst;Ann;124,00;5A;7', tracks)
    expect(result.values.abc).toEqual({ tempo: 124, key: 0, mode: 0 })
  })

  it('rejects unusable files and its own estimate exports', () => {
    expect(() => importMeasured('Title,Artist\nFirst,Ann', tracks)).toThrow('BPM')
    expect(() => importMeasured('BPM\n120', tracks)).toThrow('title')
    expect(() => importMeasured('Title,Artist,Top Genre,BPM,Spotify ID\n', tracks)).toThrow('estimates')
  })

  it('overlays values and rewards compatible keys in the DJ flow', () => {
    const [a, b, c] = applyMeasured(tracks, {
      abc: { tempo: 124, key: 9, mode: 0 },
      def: { tempo: 124, key: 4, mode: 0 },
      ghi: { tempo: 124, key: 3, mode: 0 },
    })
    expect(a.audioFeatures?.tempo).toBe(124)
    expect(transitionCost(a, b)).toBeLessThan(transitionCost(a, c))
    expect(applyMeasured(tracks, {})).toBe(tracks)
  })
})
