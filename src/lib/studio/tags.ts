/**
 * User tags per track id. Kept apart from the track cache so a sync, which
 * replaces that cache, never loses them.
 */
export type TagMap = Record<string, string[]>

export const MAX_TAG_LENGTH = 40
export const MAX_TAGS = 50

const KEY = 'cartridge.tags.v1'
const DEMO_KEY = 'cartridge.tags.demo.v1'
const keyFor = (demo: boolean) => (demo ? DEMO_KEY : KEY)

export const cleanTag = (name: string) => name.trim().replace(/\s+/g, ' ').slice(0, MAX_TAG_LENGTH).trim()

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** Every tag in use with its track count, alphabetically. */
export function listTags(map: TagMap): { name: string; count: number }[] {
  const found = new Map<string, { name: string; count: number }>()
  for (const names of Object.values(map)) {
    for (const name of names) {
      const entry = found.get(name.toLowerCase())
      if (entry) entry.count += 1
      else found.set(name.toLowerCase(), { name, count: 1 })
    }
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/** Tag the tracks. Reuses the existing spelling; returns the same map when nothing changes. */
export function addTag(map: TagMap, trackIds: string[], name: string): TagMap {
  const clean = cleanTag(name)
  if (!clean) return map
  const known = listTags(map)
  const existing = known.find((t) => same(t.name, clean))
  if (!existing && known.length >= MAX_TAGS) return map
  const tag = existing?.name ?? clean
  const next = { ...map }
  let changed = false
  for (const id of trackIds) {
    const names = next[id] ?? []
    if (names.some((n) => same(n, tag))) continue
    next[id] = [...names, tag]
    changed = true
  }
  return changed ? next : map
}

export function removeTag(map: TagMap, trackIds: string[], name: string): TagMap {
  const next = { ...map }
  for (const id of trackIds) {
    if (!next[id]) continue
    const names = next[id].filter((n) => !same(n, name))
    if (names.length) next[id] = names
    else delete next[id]
  }
  return next
}

export const deleteTag = (map: TagMap, name: string) => removeTag(map, Object.keys(map), name)

export function mergeTags(base: TagMap, extra: TagMap): TagMap {
  let merged = base
  for (const [id, names] of Object.entries(extra)) {
    for (const name of names) merged = addTag(merged, [id], name)
  }
  return merged
}

export function sanitizeTags(raw: unknown): TagMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const entries = Object.entries(raw).flatMap(([id, names]) => {
    if (!Array.isArray(names)) return []
    const clean = [...new Set(names.filter((n): n is string => typeof n === 'string').map(cleanTag).filter(Boolean))]
    return clean.length ? [[id, clean] as const] : []
  })
  return Object.fromEntries(entries)
}

/** `seed` is used only while nothing has ever been stored. */
export function loadTags(demo: boolean, seed: TagMap = {}): TagMap {
  try {
    const raw = localStorage.getItem(keyFor(demo))
    return raw === null ? seed : sanitizeTags(JSON.parse(raw))
  } catch {
    return seed
  }
}

/** False when the browser refused to store them (quota, blocked storage). */
export function saveTags(demo: boolean, map: TagMap): boolean {
  try {
    localStorage.setItem(keyFor(demo), JSON.stringify(map))
    return true
  } catch {
    return false
  }
}
