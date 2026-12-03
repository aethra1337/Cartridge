import { useRef, useState } from 'react'
import { Check } from 'lucide-react'
import { CartesianGrid, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from 'recharts'
import type { Track } from '../lib/types'
import { CHART } from '../lib/plot/theme'
import { boxSelectBounds, DRAG_THRESHOLD_PX, pointsInBox } from '../lib/plot/boxSelect'

const AXIS_NAMES = {
  danceability: 'Danceability',
  energy: 'Energy',
  valence: 'Valence (mood)',
  bpm: 'BPM',
  acousticness: 'Acousticness',
  speechiness: 'Speechiness',
  liveness: 'Liveness',
  loudness: 'Loudness (dB)',
  popularity: 'Popularity',
} as const

export type PlotAxis =
  | 'energy'
  | 'danceability'
  | 'valence'
  | 'bpm'
  | 'acousticness'
  | 'popularity'
  | 'loudness'
  | 'liveness'
  | 'speechiness'

/** Subset of the recharts chart-event state we rely on for box select. */
export interface ChartPointer {
  xValue?: number | string
  yValue?: number | string
  chartX?: number
  chartY?: number
}

export default function PlotView({
  tracks,
  onSelect,
  onSelectMany,
}: {
  tracks: Track[]
  onSelect: (id: string) => void
  onSelectMany?: (ids: string[]) => void
}) {
  const [xAxis, setXAxis] = useState<PlotAxis>('danceability')
  const [yAxis, setYAxis] = useState<PlotAxis>('energy')
  const hasPopularity = tracks.some((t) => t.popularity >= 0)
  const [sizeChoice, setSizeAxis] = useState<PlotAxis | 'none'>('none')
  const sizeAxis = sizeChoice === 'popularity' && !hasPopularity ? 'none' : sizeChoice
  // Box-select drag state: data-space anchor + pixel-space live rect.
  const dragStartData = useRef<{ x: number; y: number } | null>(null)
  const dragStartPx = useRef<{ x: number; y: number } | null>(null)
  const [dragRect, setDragRect] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  const chartShellRef = useRef<HTMLDivElement | null>(null)

  /** Translate recharts wrapper pixels into shell pixels for the overlay. */
  const toShellPx = (p: ChartPointer): { x: number; y: number } | null => {
    if (typeof p.chartX !== 'number' || typeof p.chartY !== 'number') return null
    const shell = chartShellRef.current?.querySelector('.recharts-wrapper')?.getBoundingClientRect()
    const root = chartShellRef.current?.getBoundingClientRect()
    const dx = (shell?.left ?? 0) - (root?.left ?? 0)
    const dy = (shell?.top ?? 0) - (root?.top ?? 0)
    return { x: p.chartX + dx, y: p.chartY + dy }
  }

  const getMetricValue = (t: Track, axis: PlotAxis): number => {
    switch (axis) {
      case 'energy':
        return Math.round((t.audioFeatures?.energy || 0.5) * 100)
      case 'danceability':
        return Math.round((t.audioFeatures?.danceability || 0.5) * 100)
      case 'valence':
        return Math.round((t.audioFeatures?.valence || 0.5) * 100)
      case 'acousticness':
        return Math.round((t.audioFeatures?.acousticness || 0.2) * 100)
      case 'speechiness':
        return Math.round((t.audioFeatures?.speechiness || 0.05) * 100)
      case 'liveness':
        return Math.round((t.audioFeatures?.liveness || 0.1) * 100)
      case 'loudness':
        return Number((t.audioFeatures?.loudness ?? -14).toFixed(1))
      case 'popularity':
        return Math.max(0, t.popularity)
      case 'bpm':
        return Math.round(t.audioFeatures?.tempo || 120)
    }
  }

  const axisDomain = (axis: PlotAxis): [number, number] | ['auto', 'auto'] => {
    if (axis === 'bpm') return [50, 210]
    if (axis === 'loudness') return [-60, 0]
    if (axis === 'popularity') return [0, 100]
    return [0, 100]
  }

  const axisOptions = (Object.keys(AXIS_NAMES) as PlotAxis[])
    .filter((axis) => axis !== 'popularity' || hasPopularity)
    .map((axis) => (
      <option key={axis} value={axis}>
        {AXIS_NAMES[axis]}
      </option>
    ))

  const data = tracks
    .filter((track) => track.audioFeatures)
    .slice(0, 1200)
    .map((track) => {
      const rawSize = sizeAxis === 'none' ? 1 : getMetricValue(track, sizeAxis)
      // Loudness is negative (dB): shift to a positive spread so the
      // size scale never gets a degenerate all-constant domain (NaN bubbles).
      const z = sizeAxis === 'loudness' ? Math.max(rawSize + 60, 4) : Math.max(rawSize, 8)
      return {
        x: getMetricValue(track, xAxis),
        y: getMetricValue(track, yAxis),
        z,
        id: track.id,
        name: track.name,
        artist: track.artist,
        bpm: Math.round(track.audioFeatures?.tempo || 0),
        energy: Math.round((track.audioFeatures?.energy || 0) * 100),
        valence: Math.round((track.audioFeatures?.valence || 0) * 100),
      }
    })
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z))

  return (
    <section className="plot-view">
      <div className="plot-heading" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2>
            {AXIS_NAMES[yAxis]} × {AXIS_NAMES[xAxis]}
          </h2>
          <p>Click a point to stage it, or drag a box to stage many.</p>
        </div>

        <div className="plot-controls">
          <label style={{ fontSize: 11, fontWeight: 650, display: 'flex', alignItems: 'center', gap: 6 }}>
            X axis:
            <select value={xAxis} onChange={(e) => setXAxis(e.target.value as PlotAxis)}>
              {axisOptions}
            </select>
          </label>

          <label style={{ fontSize: 11, fontWeight: 650, display: 'flex', alignItems: 'center', gap: 6 }}>
            Y axis:
            <select value={yAxis} onChange={(e) => setYAxis(e.target.value as PlotAxis)}>
              {axisOptions}
            </select>
          </label>

          <label style={{ fontSize: 11, fontWeight: 650, display: 'flex', alignItems: 'center', gap: 6 }}>
            Size:
            <select value={sizeAxis} onChange={(e) => setSizeAxis(e.target.value as PlotAxis | 'none')}>
              <option value="none">Same size</option>
              {axisOptions}
            </select>
          </label>
        </div>
      </div>

      <div className="plot-actions">
        <button
          className="button button-light"
          onClick={() => onSelectMany?.(data.slice(0, 100).map((d) => d.id))}
          disabled={!data.length}
        >
          <Check size={13} /> Add first {Math.min(100, data.length)} plotted to staging
        </button>
        <span className="plot-hint">Showing {data.length.toLocaleString()} of {tracks.length.toLocaleString()} tracks</span>
      </div>

      <div className="chart-shell">
        <div ref={chartShellRef} style={{ position: 'relative', cursor: 'crosshair' }}>
        <ResponsiveContainer width="100%" height={440}>
          <ScatterChart
            margin={{ top: 18, right: 22, bottom: 30, left: 0 }}
            onMouseDown={(s) => {
              const p = s as unknown as ChartPointer
              if (typeof p.xValue === 'number' && typeof p.yValue === 'number') {
                dragStartData.current = { x: p.xValue, y: p.yValue }
                dragStartPx.current = toShellPx(p)
              }
            }}
            onMouseMove={(s) => {
              if (!dragStartData.current || !dragStartPx.current) return
              const px = toShellPx(s as unknown as ChartPointer)
              if (!px) return
              const anchor = dragStartPx.current
              setDragRect({ x0: anchor.x, y0: anchor.y, x1: px.x, y1: px.y })
            }}
            onMouseUp={(s) => {
              const start = dragStartData.current
              dragStartData.current = null
              dragStartPx.current = null
              const rect = dragRect
              setDragRect(null)
              if (!start || !rect) return
              if (Math.abs(rect.x1 - rect.x0) < DRAG_THRESHOLD_PX && Math.abs(rect.y1 - rect.y0) < DRAG_THRESHOLD_PX) {
                return // plain click — the Scatter onClick handles it
              }
              const p = s as unknown as ChartPointer
              if (typeof p.xValue !== 'number' || typeof p.yValue !== 'number') return
              const box = boxSelectBounds(start, { x: p.xValue, y: p.yValue })
              const ids = pointsInBox(data, box).map((d) => d.id)
              if (ids.length) onSelectMany?.(ids)
            }}
            onMouseLeave={() => {
              dragStartData.current = null
              dragStartPx.current = null
              setDragRect(null)
            }}
          >
            <CartesianGrid stroke={CHART.grid} />
            <XAxis
              type="number"
              dataKey="x"
              name={xAxis}
              domain={axisDomain(xAxis)}
              tick={{ fontSize: 11, fill: '#b0a491' }}
              label={{ value: AXIS_NAMES[xAxis], position: 'bottom', offset: 15, style: { fill: CHART.label, fontSize: 11 } }}
            />
            <YAxis
              type="number"
              dataKey="y"
              name={yAxis}
              domain={axisDomain(yAxis)}
              tick={{ fontSize: 11, fill: '#b0a491' }}
              label={{ value: AXIS_NAMES[yAxis], angle: -90, position: 'left', offset: 10, style: { fill: CHART.label, fontSize: 11 } }}
            />
            <ZAxis type="number" dataKey="z" range={sizeAxis === 'none' ? [64, 64] : [50, 240]} />
            <Tooltip
              cursor={{ strokeDasharray: '3 3' }}
              content={({ active, payload }) => {
                if (active && payload && payload.length) {
                  const p = payload[0].payload as { name: string; artist: string; bpm: number; energy: number; valence: number }
                  return (
                    <div style={{ background: '#100c09', color: '#ffffff', padding: '8px 12px', borderRadius: 6, fontSize: 12, border: '1px solid #2b2119' }}>
                      <strong>{p.name}</strong>
                      <div style={{ color: '#b0a491' }}>{p.artist}</div>
                      <div style={{ color: '#ffffff', marginTop: 4 }}>
                        {p.bpm} BPM · Energy {p.energy}% · Mood (Valence) {p.valence}%
                      </div>
                    </div>
                  )
                }
                return null
              }}
            />
            <Scatter
              name="Tracks"
              data={data}
              fill={CHART.mark}
              fillOpacity={0.65}
              stroke={CHART.surface}
              strokeWidth={1}
              isAnimationActive={false}
              onClick={(point) => {
                const p = point as unknown as { payload?: { id?: string }; id?: string }
                const id = p.payload?.id ?? p.id
                if (id) onSelect(id)
              }}
            />
          </ScatterChart>
        </ResponsiveContainer>
        {dragRect && Math.abs(dragRect.x1 - dragRect.x0) + Math.abs(dragRect.y1 - dragRect.y0) > DRAG_THRESHOLD_PX && (
          <div
            style={{
              position: 'absolute',
              left: Math.min(dragRect.x0, dragRect.x1),
              top: Math.min(dragRect.y0, dragRect.y1),
              width: Math.abs(dragRect.x1 - dragRect.x0),
              height: Math.abs(dragRect.y1 - dragRect.y0),
              border: '1px solid #fb7c1f',
              background: 'rgba(251, 124, 31, 0.12)',
              pointerEvents: 'none',
            }}
          />
        )}
        </div>
      </div>
    </section>
  )
}
