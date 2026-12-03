/** Genre helpers: broad families over Spotify's micro-genres, plus Turkish labels. */

export const GENRE_FAMILIES: { id: string; label: string; pattern: RegExp }[] = [
  { id: 'hiphop', label: 'Hip Hop & Rap', pattern: /hip hop|\brap\b|\btrap\b|drill|grime|horrorcore/ },
  { id: 'rock', label: 'Rock', pattern: /rock|grunge|shoegaze|\bpunk\b|\bemo\b/ },
  { id: 'metal', label: 'Metal', pattern: /metal|deathcore/ },
  { id: 'pop', label: 'Pop', pattern: /pop\b/ },
  { id: 'electronic', label: 'Electronic', pattern: /house|techno|\bedm\b|electro|dubstep|drum and bass|jungle|phonk|trance|hardstyle|synthwave|breakcore|gabber|bass music|future bass|rave/ },
  { id: 'rnb', label: 'R&B, Soul & Funk', pattern: /r&b|soul|funk|disco/ },
  { id: 'jazz', label: 'Jazz & Blues', pattern: /jazz|blues|swing|big band|bossa/ },
  { id: 'classical', label: 'Classical & Score', pattern: /classical|orchestra|soundtrack|\bscore\b|opera/ },
  { id: 'folk', label: 'Folk & Country', pattern: /folk|country|americana|singer-songwriter/ },
  { id: 'chill', label: 'Ambient & Lo-fi', pattern: /ambient|lo-fi|downtempo|trip hop|vaporwave|slowcore|chill/ },
  { id: 'turkish', label: 'Turkish', pattern: /turk|türk|anatolian|anadolu|arabesk|oyun havas/ },
]

export function familiesFor(genres: string[]): { id: string; label: string }[] {
  const lower = genres.map((g) => g.toLowerCase())
  return GENRE_FAMILIES.filter((family) => lower.some((g) => family.pattern.test(g)))
}

const TURKISH_EXACT: Record<string, string> = {
  'classic rock': 'klasik rock',
  'anatolian rock': 'anadolu rock',
  classical: 'klasik',
  neoclassical: 'neoklasik',
  jazz: 'caz',
  'vocal jazz': 'vokal caz',
  electronic: 'elektronik',
  disco: 'disko',
  soundtrack: 'film müziği',
  orchestra: 'orkestra',
  christmas: 'yılbaşı',
  'swing music': 'swing müziği',
}

const TURKISH_PREFIX: [string, string][] = [
  ['turkish ', 'türkçe '],
  ['french ', 'fransız '],
  ['german ', 'alman '],
  ['british ', 'ingiliz '],
  ['uk ', 'ingiliz '],
  ['brazilian ', 'brezilya '],
]

/** Display-only translation; bin ids keep Spotify's original genre string. */
export function genreLabel(genre: string, lang: 'en' | 'tr'): string {
  if (lang !== 'tr') return genre
  const lower = genre.toLowerCase()
  if (TURKISH_EXACT[lower]) return TURKISH_EXACT[lower]
  const prefix = TURKISH_PREFIX.find(([en]) => lower.startsWith(en))
  return prefix ? prefix[1] + lower.slice(prefix[0].length) : genre
}
