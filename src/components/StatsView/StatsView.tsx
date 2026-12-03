import { useMemo } from 'react'
import { Bar, BarChart, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useLang, useT } from '../../lib/i18n'
import { familiesFor, genreLabel } from '../../lib/oym/genres'
import { CHART } from '../../lib/plot/theme'
import type { Track } from '../../lib/types'

type Datum = { name: string; count: number }

function count(values: Iterable<string>) {
  const map = new Map<string, number>()
  for (const v of values) map.set(v, (map.get(v) || 0) + 1)
  return map
}

const top = (map: Map<string, number>, limit: number): Datum[] =>
  [...map.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([name, n]) => ({ name, count: n }))

/** Ranked horizontal bars: values are labelled directly, so no value axis or grid. */
function Ranking({ title, data }: { title: string; data: Datum[] }) {
  if (!data.length) return null
  return (
    <div className="chart-shell">
      <p className="kicker">{title}</p>
      <ResponsiveContainer width="100%" height={data.length * 28 + 12}>
        <BarChart data={data} layout="vertical" margin={{ top: 6, right: 40, left: 0, bottom: 0 }}>
          <XAxis type="number" hide />
          <YAxis
            type="category"
            dataKey="name"
            width={128}
            axisLine={false}
            tickLine={false}
            interval={0}
            tick={{ fontSize: 11, fill: CHART.label }}
            tickFormatter={(v: string) => (v.length > 19 ? `${v.slice(0, 18)}…` : v)}
          />
          <Tooltip cursor={{ fill: CHART.hover }} contentStyle={CHART.tooltip} itemStyle={{ color: CHART.ink }} />
          <Bar dataKey="count" name="Tracks" fill={CHART.mark} barSize={14} radius={[0, 4, 4, 0]} isAnimationActive={false}>
            <LabelList dataKey="count" position="right" style={{ fontSize: 11, fill: CHART.ink }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

/** Ordered distribution (years, tempo): columns keep the natural order. */
function Distribution({ title, data, wide }: { title: string; data: Datum[]; wide?: boolean }) {
  if (!data.length) return null
  return (
    <div className={`chart-shell ${wide ? 'wide' : ''}`}>
      <p className="kicker">{title}</p>
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap={2}>
          <XAxis dataKey="name" tickLine={false} axisLine={{ stroke: CHART.axis }} tick={{ fontSize: 11, fill: CHART.label }} minTickGap={12} />
          <YAxis width={36} tickLine={false} axisLine={false} allowDecimals={false} tick={{ fontSize: 11, fill: CHART.label }} />
          <Tooltip cursor={{ fill: CHART.hover }} contentStyle={CHART.tooltip} itemStyle={{ color: CHART.ink }} />
          <Bar dataKey="count" name="Tracks" fill={CHART.mark} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

export default function StatsView({ tracks }: { tracks: Track[] }) {
  const t = useT()
  const { lang } = useLang()

  const stats = useMemo(() => {
    if (!tracks.length) return null
    const artists = count(tracks.map((tr) => tr.artist.split(',')[0]?.trim() || tr.artist))
    const genres = count(tracks.flatMap((tr) => tr.artistGenres))
    const families = count(tracks.flatMap((tr) => familiesFor(tr.artistGenres).map((f) => f.label)))
    const years = tracks.flatMap((tr) => (tr.year ? [tr.year] : []))
    const byYear = count(years.map(String))
    const first = years.length ? years.reduce((a, b) => Math.min(a, b)) : 0
    const last = years.length ? years.reduce((a, b) => Math.max(a, b)) : -1
    // Every year in range, so gaps read as gaps.
    const yearly = Array.from({ length: last - first + 1 }, (_, i) => ({ name: String(first + i), count: byYear.get(String(first + i)) ?? 0 }))

    const featured = tracks.flatMap((tr) => (tr.audioFeatures ? [tr.audioFeatures] : []))
    const tempoBins = new Map<number, number>()
    for (const f of featured) {
      const bin = Math.floor(f.tempo / 10) * 10
      tempoBins.set(bin, (tempoBins.get(bin) || 0) + 1)
    }
    const tempo = [...tempoBins.entries()].sort((a, b) => a[0] - b[0]).map(([bin, n]) => ({ name: String(bin), count: n }))

    const avg = (pick: (f: (typeof featured)[number]) => number) =>
      featured.length ? Math.round(featured.reduce((s, f) => s + pick(f), 0) / featured.length) : null
    const pct = (n: number | null) => (n === null ? '—' : `${n}%`)

    return {
      tiles: [
        [t('tracks'), tracks.length.toLocaleString()],
        [t('statsArtistsWord'), artists.size.toLocaleString()],
        [t('statsMinutesWord'), Math.round(tracks.reduce((s, tr) => s + (tr.durationMs || 0), 0) / 60000).toLocaleString()],
        [t('statsAvgBpm'), String(avg((f) => f.tempo) ?? '—')],
        [t('statsAvgEnergy'), pct(avg((f) => f.energy * 100))],
        [t('statsAvgDance'), pct(avg((f) => f.danceability * 100))],
        [t('statsAvgValence'), pct(avg((f) => f.valence * 100))],
      ],
      artists: top(artists, 10),
      genres: top(genres, 10),
      families: top(families, 12),
      yearly,
      tempo,
    }
  }, [tracks, t])

  if (!stats) {
    return (
      <div className="empty">
        <strong>{t('statsEmpty')}</strong>
        <span>{t('statsEmptySub')}</span>
      </div>
    )
  }

  return (
    <section className="stats-view">
      <div className="stat-tiles">
        {stats.tiles.map(([label, value]) => (
          <div className="stat-tile" key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <div className="chart-grid">
        <Ranking title={t('statsArtists')} data={stats.artists} />
        <Ranking title={t('statsGenres')} data={stats.genres.map((d) => ({ ...d, name: genreLabel(d.name, lang) }))} />
        <Ranking title={t('statsFamilies')} data={stats.families} />
        <Distribution title={t('statsTempo')} data={stats.tempo} />
        <Distribution title={t('statsYears')} data={stats.yearly} wide />
      </div>
    </section>
  )
}
