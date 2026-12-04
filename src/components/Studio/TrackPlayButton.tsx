import { Play } from 'lucide-react'
import { decidePlaybackMode } from '../../lib/spotify/player'
import type { Track } from '../../lib/types'

export default function TrackPlayButton({
  track,
  size,
  playing,
  playingKind,
  fullReady,
  isPremium,
  onPlay,
}: {
  track: Track
  size: number
  playing: boolean
  playingKind: 'full' | 'preview' | null
  fullReady: boolean
  isPremium: boolean | null
  onPlay: () => void
}) {
  const mode = decidePlaybackMode(track, fullReady, isPremium)
  const title = playing
    ? playingKind === 'full'
      ? 'Pause full track'
      : 'Pause preview'
    : mode === 'full'
      ? 'Play full track (Spotify Premium)'
      : mode === 'preview'
        ? 'Play 30s preview'
        : 'No playback available'
  return (
    <button
      className="table-play"
      title={title}
      aria-label={title}
      disabled={mode === 'none'}
      onClick={onPlay}
    >
      {playing ? '||' : <Play size={size} fill="currentColor" />}
    </button>
  )
}
