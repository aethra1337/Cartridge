import { useEffect, useRef, useState } from 'react'
import { getCurrentUser, pauseDevicePlayback, playUrisOnDevice, SpotifyApiError } from '../../lib/spotify/api'
import { decidePlaybackMode, ensurePlayer, getPlayerDeviceId, pauseFullPlayback, teardownPlayer } from '../../lib/spotify/player'
import type { Track } from '../../lib/types'

/** Track playback, plus what the account check tells us along the way. */
export function usePlayback(token: string | null) {
  const [playingId, setPlayingId] = useState<string | null>(null)
  // 'full' = Web Playback SDK device (Premium), 'preview' = 30s clip element
  const [playingKind, setPlayingKind] = useState<'full' | 'preview' | null>(null)
  const [playerDeviceId, setPlayerDeviceId] = useState<string | null>(null)
  const [isPremium, setIsPremium] = useState<boolean | null>(null)
  // Spotify answers 403 to accounts that are not on the app's allowlist
  const [notAllowed, setNotAllowed] = useState(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  // Full-track playback: detect Premium, then connect a Web Playback device.
  // Anything failing here stays invisible — 30s previews keep working.
  useEffect(() => {
    if (!token) {
      teardownPlayer()
      return
    }
    let cancelled = false
    getCurrentUser()
      .then((user) => {
        if (cancelled) return
        setNotAllowed(false)
        if (user.product && user.product !== 'premium') {
          setIsPremium(false)
        } else {
          ensurePlayer()
            .then((id) => {
              if (cancelled) return
              setPlayerDeviceId(id)
              setIsPremium(id !== null)
            })
            .catch(() => {})
        }
      })
      .catch((error: unknown) => {
        if (!cancelled && error instanceof SpotifyApiError && error.status === 403) setNotAllowed(true)
      })
    return () => {
      cancelled = true
    }
  }, [token])

  // Audio preview playback (30s clips)
  const startPreviewAudio = (track: Track) => {
    if (!track.previewUrl) return
    if (playingKind === 'full') void pauseFullPlayback()
    audioRef.current?.pause()
    const audio = new Audio(track.previewUrl)
    audio.onended = () => {
      setPlayingId(null)
      setPlayingKind(null)
    }
    audio.onerror = () => {
      if (audioRef.current === audio) {
        audioRef.current = null
        setPlayingId(null)
        setPlayingKind(null)
      }
    }
    audioRef.current = audio
    // play() rejects (autoplay policy, missing preview...): reset the UI
    // instead of leaving the row stuck in "playing" state.
    void Promise.resolve(audio.play()).catch(() => {
      if (audioRef.current === audio) {
        audioRef.current = null
        setPlayingId(null)
        setPlayingKind(null)
      }
    })
    setPlayingId(track.id)
    setPlayingKind('preview')
  }

  // Unified play toggle: full track when a Premium device is ready,
  // 30s preview clip otherwise.
  const playPreview = (track: Track) => {
    if (playingId === track.id) {
      if (playingKind === 'full') {
        void pauseFullPlayback()
        const dev = getPlayerDeviceId()
        if (dev) void pauseDevicePlayback(dev).catch(() => {})
      } else {
        audioRef.current?.pause()
      }
      setPlayingId(null)
      setPlayingKind(null)
      return
    }
    const mode = decidePlaybackMode(track, playerDeviceId !== null, isPremium)
    if (mode === 'none') return
    if (mode === 'full' && playerDeviceId) {
      audioRef.current?.pause()
      audioRef.current = null
      const dev = playerDeviceId
      void playUrisOnDevice(dev, [track.uri])
        .then(() => {
          setPlayingId(track.id)
          setPlayingKind('full')
        })
        .catch(() => {
          // device hiccup or stale scopes — fall back to the preview clip
          startPreviewAudio(track)
        })
      return
    }
    startPreviewAudio(track)
  }

  /** Silence everything and forget the account, on disconnect. */
  const stop = () => {
    teardownPlayer()
    audioRef.current?.pause()
    setPlayingId(null)
    setPlayingKind(null)
    setPlayerDeviceId(null)
    setIsPremium(null)
    setNotAllowed(false)
  }

  return { playingId, playingKind, isPremium, notAllowed, fullReady: playerDeviceId !== null, toggle: playPreview, stop }
}

export type Playback = ReturnType<typeof usePlayback>
