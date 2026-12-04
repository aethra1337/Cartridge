import { useMemo } from 'react'
import { Music2, Sparkles, X } from 'lucide-react'
import { useT } from '../../lib/i18n'
import { PLAYLIST_PRESETS, type PlaylistPreset } from '../../lib/oym/presets'
import type { DEFAULT_WIZARD } from '../../lib/studio/wizard'
import type { Track } from '../../lib/types'

function fisherYates<T>(list: T[]): T[] {
  const arr = [...list]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

function trackMatchesMood(track: Track, mood: string): boolean {
  if (mood === 'all') return true
  const energy = track.audioFeatures?.energy ?? 0.55
  const valence = track.audioFeatures?.valence ?? 0.5
  const dance = track.audioFeatures?.danceability ?? 0.55
  const tempo = track.audioFeatures?.tempo ?? 120
  switch (mood) {
    case 'amped':
      return energy >= 0.75 && valence >= 0.5
    case 'danceable':
      return dance >= 0.65
    case 'chill':
      return energy <= 0.45 && tempo <= 110
    case 'anger':
      return energy >= 0.7 && valence <= 0.35
    case 'sad':
      return energy <= 0.45 && valence <= 0.35
    case 'happy':
      return valence >= 0.65
    default:
      return true
  }
}

/** Filter by genre, mood or tempo, order the flow, and save as a playlist. */
export default function WizardModal({
  tracks,
  config: wizardConfig,
  setConfig: setWizardConfig,
  sourceName,
  saving: isSavingPlaylist,
  onCreate,
  onClose,
}: {
  tracks: Track[]
  config: typeof DEFAULT_WIZARD
  setConfig: (next: typeof DEFAULT_WIZARD) => void
  sourceName: string
  saving: boolean
  onCreate: (title: string, tracks: Track[], description: string) => Promise<void>
  onClose: () => void
}) {
  const t = useT()

  // Auto-Playlist Wizard Filter & Generation
  const wizardMatchingTracks = useMemo(() => {
    const base = tracks.filter((t) => {
      if (wizardConfig.genre !== 'all' && !t.artistGenres.some((g) => g.toLowerCase() === wizardConfig.genre.toLowerCase())) {
        return false
      }
      if (wizardConfig.decade !== 'all' && t.decade !== wizardConfig.decade) {
        return false
      }
      if (!trackMatchesMood(t, wizardConfig.mood)) return false
      const bpm = t.audioFeatures?.tempo || 120
      if (wizardConfig.bpm === 'slow' && bpm >= 90) return false
      if (wizardConfig.bpm === 'moderate' && (bpm < 90 || bpm >= 120)) return false
      if (wizardConfig.bpm === 'fast' && bpm < 120) return false

      const energy = t.audioFeatures?.energy !== undefined ? t.audioFeatures.energy : 0.5
      if (wizardConfig.energy === 'chill' && energy >= 0.45) return false
      if (wizardConfig.energy === 'high' && energy < 0.65) return false

      return true
    })
    if (wizardConfig.flowOrder === 'shuffle') return fisherYates(base).slice(0, wizardConfig.limit)
    return base
      .sort((a, b) => {
        if (wizardConfig.flowOrder === 'bpm_ramp') {
          return (a.audioFeatures?.tempo || 0) - (b.audioFeatures?.tempo || 0)
        }
        if (wizardConfig.flowOrder === 'energy_ramp') {
          return (a.audioFeatures?.energy || 0) - (b.audioFeatures?.energy || 0)
        }
        if (wizardConfig.flowOrder === 'newest') {
          return new Date(b.addedAt).getTime() - new Date(a.addedAt).getTime()
        }
        if (wizardConfig.flowOrder === 'popularity') {
          return b.popularity - a.popularity
        }
        return 0
      })
      .slice(0, wizardConfig.limit)
  }, [tracks, wizardConfig])

  // One-click preset export: filter + sort + save, no manual config needed
  const applyPreset = (preset: PlaylistPreset) => {
    const picked = tracks.filter(preset.filter).sort(preset.sort).slice(0, wizardConfig.limit)
    void onCreate(preset.suggestedPlaylistTitle, picked, preset.suggestedDescription)
  }

  // Unique decades for wizard
  const uniqueDecades = useMemo(() => {
    const set = new Set<string>()
    tracks.forEach((t) => {
      if (t.decade) set.add(t.decade)
    })
    return [...set].sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
  }, [tracks])

  // Unique genres for wizard
  const topGenresList = useMemo(() => {
    const countMap = new Map<string, number>()
    tracks.forEach((t) => {
      t.artistGenres.forEach((g) => {
        countMap.set(g, (countMap.get(g) || 0) + 1)
      })
    })
    return [...countMap.entries()].sort((a, b) => b[1] - a[1]).slice(0, 60)
  }, [tracks])

  return (
    <div className="modal-overlay" onClick={() => onClose()}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>
            <Sparkles size={18} color="var(--accent)" /> {t('wizardTitle')}
          </h2>
          <button className="modal-close" onClick={() => onClose()}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div className="modal-field">
            <label>{t('quickStart')}</label>
            <div className="preset-grid">
              {PLAYLIST_PRESETS.filter((preset) => tracks.some(preset.filter)).map((preset) => {
                const count = tracks.filter(preset.filter).length
                return (
                  <button
                    key={preset.id}
                    className="preset-chip"
                    title={preset.description}
                    disabled={!count || isSavingPlaylist}
                    onClick={() => applyPreset(preset)}
                  >
                    <strong>{preset.name}</strong>
                    <span>{count} tracks</span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="modal-field">
            <label>{t('playlistName')}</label>
            <input
              value={wizardConfig.title}
              onChange={(e) => setWizardConfig({ ...wizardConfig, title: e.target.value })}
              placeholder="e.g. 130 BPM Workout Flow"
            />
          </div>

          <div className="modal-field">
            <label>{t('description')}</label>
            <input
              value={wizardConfig.description}
              onChange={(e) => setWizardConfig({ ...wizardConfig, description: e.target.value })}
              placeholder="e.g. Energy build playlist created with Cartridge"
            />
          </div>

          <div className="modal-grid-2">
            <div className="modal-field">
              <label>{t('genre')}</label>
              <select
                value={wizardConfig.genre}
                onChange={(e) => setWizardConfig({ ...wizardConfig, genre: e.target.value })}
              >
                <option value="all">{t('allGenres')}</option>
                {topGenresList.map(([genre, count]) => (
                  <option key={genre} value={genre}>
                    {genre} ({count})
                  </option>
                ))}
              </select>
            </div>

            <div className="modal-field">
              <label>{t('decade')}</label>
              <select
                value={wizardConfig.decade}
                onChange={(e) => setWizardConfig({ ...wizardConfig, decade: e.target.value })}
              >
                <option value="all">{t('allDecades')}</option>
                {uniqueDecades.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="modal-grid-2">
            <div className="modal-field">
              <label>{t('bpmTempo')}</label>
              <select
                value={wizardConfig.bpm}
                onChange={(e) => setWizardConfig({ ...wizardConfig, bpm: e.target.value })}
              >
                <option value="all">{t('anyTempo')}</option>
                <option value="slow">Slow (&lt; 90 BPM)</option>
                <option value="moderate">Moderate (90-120 BPM)</option>
                <option value="fast">Fast (120+ BPM)</option>
              </select>
            </div>

            <div className="modal-field">
              <label>{t('energy')}</label>
              <select
                value={wizardConfig.energy}
                onChange={(e) => setWizardConfig({ ...wizardConfig, energy: e.target.value })}
              >
                <option value="all">{t('anyEnergy')}</option>
                <option value="chill">Chill (&lt; 45%)</option>
                <option value="high">High Energy (65%+)</option>
              </select>
            </div>
          </div>

          <div className="modal-grid-2">
            <div className="modal-field">
              <label>{t('mood')}</label>
              <select
                value={wizardConfig.mood}
                onChange={(e) => setWizardConfig({ ...wizardConfig, mood: e.target.value })}
              >
                <option value="all">{t('anyMood')}</option>
                <option value="amped">Amped</option>
                <option value="danceable">Danceable</option>
                <option value="chill">Chill</option>
                <option value="anger">Anger</option>
                <option value="sad">Sad</option>
                <option value="happy">Happy</option>
              </select>
            </div>

            <div className="modal-field">
              <label>{t('trackLimit')}</label>
              <select
                value={wizardConfig.limit}
                onChange={(e) => setWizardConfig({ ...wizardConfig, limit: Number(e.target.value) })}
              >
                <option value={20}>20 Tracks</option>
                <option value={30}>30 Tracks</option>
                <option value={50}>50 Tracks</option>
                <option value={100}>100 Tracks</option>
                <option value={9999}>All Matching</option>
              </select>
            </div>
          </div>

          <div className="modal-grid-2">
            <div className="modal-field" style={{ gridColumn: '1 / -1' }}>
              <label>{t('flowOrdering')}</label>
              <select
                value={wizardConfig.flowOrder}
                onChange={(e) =>
                  setWizardConfig({
                    ...wizardConfig,
                    flowOrder: e.target.value as 'bpm_ramp' | 'energy_ramp' | 'newest' | 'popularity' | 'shuffle',
                  })
                }
              >
                <option value="bpm_ramp">BPM ramp — slow to fast</option>
                <option value="energy_ramp">Energy ramp — builds up</option>
                <option value="newest">Recently added first</option>
                <option value="popularity">Most popular first</option>
                <option value="shuffle">Shuffle</option>
              </select>
            </div>
          </div>

          <div className="matching-preview-badge">
            <span>{t('matching')} {sourceName}:</span>
            <strong>{wizardMatchingTracks.length} {t('tracksReady')}</strong>
          </div>
        </div>

        <div className="modal-footer">
          <button className="button button-light" onClick={() => onClose()}>
            {t('cancel')}
          </button>
          <button
            className="button button-accent"
            disabled={!wizardMatchingTracks.length || isSavingPlaylist}
            onClick={() => void onCreate(wizardConfig.title, wizardMatchingTracks, wizardConfig.description)}
          >
            <Music2 size={15} /> {isSavingPlaylist ? t('saving') : t('createSave')}
          </button>
        </div>
      </div>
    </div>
  )
}
