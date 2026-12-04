/**
 * Measured audio values imported from a CSV or tab-separated export (DJ tools,
 * spreadsheets). Stored per track id, apart from the cache, and laid over the
 * estimates when the library is shown.
 */
import { normalizeArtist } from '../oym/duplicates'
import type { Track } from '../types'

export interface Measured {
  tempo?: number
  /** Pitch class 0-11, always paired with `mode` (1 major, 0 minor). */
  key?: number
  mode?: number
  energy?: number
  danceability?: number
  valence?: number
}

export type MeasuredMap = Record<string, Measured>

const KEY = 'cartridge.measured.v1'
const DEMO_KEY = 'cartridge.measured.demo.v1'

const NOTES: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }
/** Camelot wheel number to pitch class, for minor (A) and major (B). */
const CAMELOT_MINOR = [8, 3, 10, 5, 0, 7, 2, 9, 4, 11, 6, 1]
const CAMELOT_MAJOR = [11, 6, 1, 8, 3, 10, 5, 0, 7, 2, 9, 4]

/** Accepts Camelot ("8A") and note names ("Am", "F# major", "Bbmin"). */
export function parseKey(raw: string): { key: number; mode: number } | null {
  const text = raw.trim().replace('♯', '#').replace('♭', 'b')
  const camelot = text.match(/^(1[0-2]|0?[1-9])\s*([ABab])$/)
  if (camelot) {
    const minor = camelot[2].toUpperCase() === 'A'
    return { key: (minor ? CAMELOT_MINOR : CAMELOT_MAJOR)[Number(camelot[1]) - 1], mode: minor ? 0 : 1 }
  }
  const note = text.match(/^([A-Ga-g])([#b]?)\s*(m|min|minor|maj|major)?$/i)
  if (!note) return null
  const shift = note[2] === '#' ? 1 : note[2] ? -1 : 0
  return { key: (NOTES[note[1].toLowerCase()] + shift + 12) % 12, mode: /^m(in|inor)?$/i.test(note[3] ?? '') && note[3] !== 'M' ? 0 : 1 }
}

export function camelot(key: number, mode: number): string {
  const index = (mode === 0 ? CAMELOT_MINOR : CAMELOT_MAJOR).indexOf(key)
  return index < 0 ? '' : `${index + 1}${mode === 0 ? 'A' : 'B'}`
}

/** UTF-8, or UTF-16 when the file says so (some DJ tools export that). */
export function decodeText(buffer: ArrayBuffer): string {
  const [a, b] = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength))
  const encoding = a === 0xff && b === 0xfe ? 'utf-16le' : a === 0xfe && b === 0xff ? 'utf-16be' : 'utf-8'
  return new TextDecoder(encoding).decode(buffer)
}

/** Delimited text with quoted fields. The header line decides the delimiter. */
export function parseTable(text: string): string[][] {
  const source = text.replace(/^﻿/, '')
  const header = source.slice(0, source.search(/\r|\n|$/))
  const delimiter = ['\t', ';', ','].reduce((best, d) => (header.split(d).length > header.split(best).length ? d : best), ',')
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < source.length; i++) {
    const c = source[i]
    if (quoted) {
      if (c !== '"') field += c
      else if (source[i + 1] === '"') field += source[++i]
      else quoted = false
    } else if (c === '"' && !field) quoted = true
    else if (c === delimiter) {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && source[i + 1] === '\n') i++
      rows.push([...row, field])
      row = []
      field = ''
    } else field += c
  }
  if (field || row.length) rows.push([...row, field])
  return rows.filter((r) => r.some((cell) => cell.trim()))
}

const COLUMNS = {
  id: ['spotify id', 'spotify uri', 'track uri', 'uri', 'spotify track id'],
  title: ['track name', 'title', 'track title', 'name', 'song'],
  artist: ['artist name(s)', 'artist', 'artists', 'artist name'],
  tempo: ['bpm', 'tempo'],
  key: ['camelot', 'key', 'initial key', 'tonality'],
  mode: ['mode'],
  energy: ['energy'],
  danceability: ['danceability'],
  valence: ['valence'],
}

const simple = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
// The full title is compared: a remix has a different tempo than the original
const nameKey = (title: string, artist: string) => `${simple(title)}|${normalizeArtist(artist.replace(/;/g, ','))}`

const number = (raw: string) => Number(raw.trim().replace(',', '.'))

export function importMeasured(text: string, tracks: Track[]): { values: MeasuredMap; rows: number; matched: number } {
  const [header, ...rows] = parseTable(text)
  const names = (header ?? []).map((h) => h.trim().toLowerCase())
  const find = (options: string[]) => options.map((o) => names.indexOf(o)).find((i) => i >= 0) ?? -1
  const at = Object.fromEntries(Object.entries(COLUMNS).map(([k, v]) => [k, find(v)])) as Record<keyof typeof COLUMNS, number>

  if (names.includes('top genre') && names.includes('spotify id')) {
    throw new Error('This is a Cartridge export: its audio values are estimates, not measurements.')
  }
  if (at.tempo < 0 && at.key < 0) throw new Error('No BPM or key column found.')
  if (at.id < 0 && (at.title < 0 || at.artist < 0)) throw new Error('Needs a Spotify ID/URI column, or title and artist columns.')

  const ids = new Set(tracks.map((t) => t.id))
  const byName = new Map(tracks.map((t) => [nameKey(t.name, t.artist), t.id]))
  // Only 0-1 columns are trusted: other scales (1-10, percent) are ambiguous
  const fractions = (['energy', 'danceability', 'valence'] as const).filter(
    (f) => at[f] >= 0 && rows.every((r) => !r[at[f]]?.trim() || (number(r[at[f]]) >= 0 && number(r[at[f]]) <= 1))
  )

  const values: MeasuredMap = {}
  let matched = 0
  for (const row of rows) {
    const cell = (i: number) => (i < 0 ? '' : (row[i] ?? '').trim())
    const spotifyId = cell(at.id).split(/[:/]/).pop()?.split('?')[0] ?? ''
    const id = ids.has(spotifyId) ? spotifyId : byName.get(nameKey(cell(at.title), cell(at.artist)))
    if (!id) continue

    const value: Measured = {}
    const tempo = number(cell(at.tempo))
    if (tempo >= 30 && tempo <= 300) value.tempo = tempo

    const rawKey = cell(at.key)
    const mode = cell(at.mode)
    if (/^(1[01]|\d)$/.test(rawKey) && /^[01]$/.test(mode)) Object.assign(value, { key: Number(rawKey), mode: Number(mode) })
    else Object.assign(value, parseKey(rawKey) ?? {})

    for (const f of fractions) if (cell(at[f])) value[f] = number(cell(at[f]))

    if (Object.keys(value).length) {
      values[id] = value
      matched++
    }
  }
  return { values, rows: rows.length, matched }
}

/** Lay measured values over the estimates. Untouched tracks keep their identity. */
export function applyMeasured(tracks: Track[], map: MeasuredMap): Track[] {
  if (!Object.keys(map).length) return tracks
  return tracks.map((track) => {
    const value = map[track.id]
    return value && track.audioFeatures
      ? { ...track, audioFeatures: { ...track.audioFeatures, ...value }, measured: value }
      : track
  })
}

export function sanitizeMeasured(raw: unknown): MeasuredMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const entries = Object.entries(raw).flatMap(([id, value]) => {
    if (!value || typeof value !== 'object') return []
    const clean = Object.fromEntries(
      (['tempo', 'key', 'mode', 'energy', 'danceability', 'valence'] as const)
        .filter((f) => Number.isFinite((value as Measured)[f]))
        .map((f) => [f, (value as Measured)[f]])
    )
    return Object.keys(clean).length ? [[id, clean as Measured] as const] : []
  })
  return Object.fromEntries(entries)
}

/** `seed` is used only while nothing has ever been stored. */
export function loadMeasured(demo: boolean, seed: MeasuredMap = {}): MeasuredMap {
  try {
    const raw = localStorage.getItem(demo ? DEMO_KEY : KEY)
    return raw === null ? seed : sanitizeMeasured(JSON.parse(raw))
  } catch {
    return seed
  }
}

export function saveMeasured(demo: boolean, map: MeasuredMap): boolean {
  try {
    localStorage.setItem(demo ? DEMO_KEY : KEY, JSON.stringify(map))
    return true
  } catch {
    return false
  }
}
